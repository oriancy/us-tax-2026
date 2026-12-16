use serde_json::{json, Value};

pub const SOCIAL_SECURITY_LIMIT: f64 = 184_500.0;
pub const FUTA_WAGE_BASE: f64 = 7_000.0;
pub const FUTA_RATE: f64 = 0.006;
pub const CA_SCORP_RATE: f64 = 0.015;
pub const CA_MIN_FRANCHISE_TAX: f64 = 800.0;
pub const NYC_GCT_RATE: f64 = 0.0885;
pub const IL_PPRT_RATE: f64 = 0.015;
pub const QBI_ACTIVE_MIN_DEDUCTION_2026: f64 = 400.0;
pub const QBI_ACTIVE_MIN_INCOME_2026: f64 = 1_000.0;

pub const MILEAGE_H1_RATE: f64 = 0.725;
pub const MILEAGE_H2_RATE: f64 = 0.76;

pub const LIMIT_415C: f64 = 72_000.0;
pub const LIMIT_402G: f64 = 24_500.0;
pub const CATCH_UP_50: f64 = 8_000.0;
pub const CATCH_UP_60_63: f64 = 11_250.0;
pub const COMP_LIMIT_401A17: f64 = 360_000.0;
pub const ROTH_CATCH_UP_FICA_THRESHOLD: f64 = 150_000.0;

fn sanitize_non_negative(v: f64) -> f64 {
    if v.is_finite() {
        v.max(0.0)
    } else {
        0.0
    }
}

fn json_num(v: f64) -> Value {
    if v.is_finite() {
        if v.fract() == 0.0 && v.abs() < 9_007_199_254_740_991.0 {
            json!(v as i64)
        } else {
            json!(v)
        }
    } else {
        Value::Null
    }
}

struct FilingProfile {
    standard_deduction: f64,
    qbi_threshold: f64,
    qbi_phase_in: f64,
    additional_medicare_threshold: f64,
    brackets: &'static [(f64, f64)],
}

const BRACKETS_SINGLE: &[(f64, f64)] = &[
    (12_400.0, 0.10),
    (50_400.0, 0.12),
    (105_700.0, 0.22),
    (201_775.0, 0.24),
    (256_225.0, 0.32),
    (640_600.0, 0.35),
    (f64::INFINITY, 0.37),
];

const BRACKETS_MFJ: &[(f64, f64)] = &[
    (24_800.0, 0.10),
    (100_800.0, 0.12),
    (211_400.0, 0.22),
    (403_550.0, 0.24),
    (512_450.0, 0.32),
    (768_700.0, 0.35),
    (f64::INFINITY, 0.37),
];

const BRACKETS_MFS: &[(f64, f64)] = &[
    (12_400.0, 0.10),
    (50_400.0, 0.12),
    (105_700.0, 0.22),
    (201_775.0, 0.24),
    (256_225.0, 0.32),
    (384_350.0, 0.35),
    (f64::INFINITY, 0.37),
];

const BRACKETS_HOH: &[(f64, f64)] = &[
    (17_700.0, 0.10),
    (67_450.0, 0.12),
    (105_700.0, 0.22),
    (201_750.0, 0.24),
    (256_200.0, 0.32),
    (640_600.0, 0.35),
    (f64::INFINITY, 0.37),
];

fn filing_profile_by_threshold(threshold: f64) -> FilingProfile {
    if (threshold - 250_000.0).abs() < f64::EPSILON {
        FilingProfile {
            standard_deduction: 32_200.0,
            qbi_threshold: 403_500.0,
            qbi_phase_in: 150_000.0,
            additional_medicare_threshold: 250_000.0,
            brackets: BRACKETS_MFJ,
        }
    } else if (threshold - 125_000.0).abs() < f64::EPSILON {
        FilingProfile {
            standard_deduction: 16_100.0,
            qbi_threshold: 201_775.0,
            qbi_phase_in: 75_000.0,
            additional_medicare_threshold: 125_000.0,
            brackets: BRACKETS_MFS,
        }
    } else {
        FilingProfile {
            standard_deduction: 16_100.0,
            qbi_threshold: 201_750.0,
            qbi_phase_in: 75_000.0,
            additional_medicare_threshold: 200_000.0,
            brackets: BRACKETS_SINGLE,
        }
    }
}

fn safe_harbor_profile(status: &str) -> (&'static str, FilingProfile) {
    match status {
        "mfj" => ("mfj", filing_profile_by_threshold(250_000.0)),
        "mfs" => ("mfs", filing_profile_by_threshold(125_000.0)),
        "hoh" => (
            "hoh",
            FilingProfile {
                standard_deduction: 24_150.0,
                qbi_threshold: 201_750.0,
                qbi_phase_in: 75_000.0,
                additional_medicare_threshold: 200_000.0,
                brackets: BRACKETS_HOH,
            },
        ),
        _ => ("single", filing_profile_by_threshold(200_000.0)),
    }
}

fn compute_federal_income_tax(taxable_income: f64, brackets: &[(f64, f64)]) -> (f64, f64) {
    if taxable_income <= 0.0 {
        return (0.0, brackets[0].1);
    }
    let mut tax = 0.0;
    let mut prev = 0.0;
    let mut marginal_rate = brackets[0].1;
    for &(cap, rate) in brackets {
        if taxable_income <= prev {
            break;
        }
        tax += (taxable_income.min(cap) - prev) * rate;
        marginal_rate = rate;
        prev = cap;
    }
    (tax, marginal_rate)
}

fn compute_qbi_deduction(
    qbi_income: f64,
    taxable_before_qbi: f64,
    w2_wages: f64,
    profile: &FilingProfile,
    is_sstb: bool,
) -> f64 {
    let safe_qbi = sanitize_non_negative(qbi_income);
    let safe_taxable = sanitize_non_negative(taxable_before_qbi);
    if safe_qbi <= 0.0 || safe_taxable <= 0.0 {
        return 0.0;
    }
    let safe_w2 = sanitize_non_negative(w2_wages);
    let base20 = safe_qbi * 0.20;
    let wage_property_cap = (safe_w2 * 0.50).max(safe_w2 * 0.25);

    let (qbi_ded, active_qualified_qbi) = if safe_taxable <= profile.qbi_threshold {
        (base20, safe_qbi)
    } else if safe_taxable >= profile.qbi_threshold + profile.qbi_phase_in {
        if is_sstb {
            (0.0, 0.0)
        } else {
            (base20.min(wage_property_cap), safe_qbi)
        }
    } else {
        let ratio = (safe_taxable - profile.qbi_threshold) / profile.qbi_phase_in;
        if is_sstb {
            let applicable_pct = 1.0 - ratio;
            let eff_base = base20 * applicable_pct;
            let eff_cap = wage_property_cap * applicable_pct;
            let excess = (eff_base - eff_cap).max(0.0);
            (eff_base - excess * ratio, safe_qbi * applicable_pct)
        } else {
            let excess = (base20 - wage_property_cap).max(0.0);
            (base20 - excess * ratio, safe_qbi)
        }
    };

    let overall_cap = safe_taxable * 0.20;
    let regular_qbi = qbi_ded.min(overall_cap);
    if active_qualified_qbi >= QBI_ACTIVE_MIN_INCOME_2026 {
        let min_ded = safe_taxable.min(QBI_ACTIVE_MIN_DEDUCTION_2026);
        regular_qbi.max(min_ded)
    } else {
        regular_qbi
    }
}

fn f64_arg(args: &Value, key: &str, default: f64) -> f64 {
    args.get(key)
        .and_then(|v| {
            v.as_f64()
                .or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok()))
        })
        .unwrap_or(default)
}

fn str_arg<'a>(args: &'a Value, key: &str, default: &'a str) -> &'a str {
    args.get(key).and_then(Value::as_str).unwrap_or(default)
}

fn bool_arg(args: &Value, key: &str, default: bool) -> bool {
    args.get(key).and_then(Value::as_bool).unwrap_or(default)
}

pub fn calculate_salt_cliff(args: &Value) -> Value {
    let safe_magi = sanitize_non_negative(f64_arg(args, "magi", 0.0));
    let safe_salt = sanitize_non_negative(f64_arg(args, "saltPaid", 0.0));
    let safe_other = sanitize_non_negative(f64_arg(args, "otherItemized", 0.0));
    let raw_status = str_arg(args, "status", "mfj");
    let spouse_itemizes = bool_arg(args, "spouseItemizes", false);

    let (resolved, label, base_cap, floor, phaseout_start, phaseout_rate, std_ded, brackets) =
        match raw_status {
            "single" => (
                "single",
                "Single",
                40_400.0,
                10_000.0,
                505_000.0,
                0.30,
                16_100.0,
                BRACKETS_SINGLE,
            ),
            "hoh" => (
                "hoh",
                "Head of household",
                40_400.0,
                10_000.0,
                505_000.0,
                0.30,
                24_150.0,
                BRACKETS_HOH,
            ),
            "mfs" => (
                "mfs",
                "Married filing separately",
                20_200.0,
                5_000.0,
                252_500.0,
                0.15,
                16_100.0,
                BRACKETS_MFS,
            ),
            _ => (
                "mfj",
                "Married filing jointly",
                40_400.0,
                10_000.0,
                505_000.0,
                0.30,
                32_200.0,
                BRACKETS_MFJ,
            ),
        };

    let phaseout_end = phaseout_start + (base_cap - floor) / phaseout_rate;
    let excess_magi = (safe_magi - phaseout_start).max(0.0);
    let effective_salt_cap = if resolved == "mfs" {
        (40_400.0 - 0.30 * excess_magi).max(10_000.0) / 2.0
    } else {
        (base_cap - excess_magi * phaseout_rate).max(floor)
    };
    let deductible_salt = safe_salt.min(effective_salt_cap);
    let salt_before_phaseout = safe_salt.min(base_cap);
    let salt_lost_to_phaseout = (salt_before_phaseout - deductible_salt).max(0.0);
    let salt_disallowed_total = (safe_salt - deductible_salt).max(0.0);

    let spouse_itemizes_active = resolved == "mfs" && spouse_itemizes;
    let total_itemized = deductible_salt + safe_other;
    let standard_deduction = if spouse_itemizes_active { 0.0 } else { std_ded };
    let recommends_itemizing = spouse_itemizes_active || total_itemized > standard_deduction;
    let deduction_used = if spouse_itemizes_active {
        total_itemized
    } else {
        total_itemized.max(standard_deduction)
    };
    let itemizing_advantage = total_itemized - standard_deduction;

    let taxable_income = (safe_magi - deduction_used).max(0.0);
    let (fed_used_tax, statutory_marginal_rate) =
        compute_federal_income_tax(taxable_income, brackets);
    let (fed_std_tax, _) =
        compute_federal_income_tax((safe_magi - standard_deduction).max(0.0), brackets);
    let (fed_item_tax, _) =
        compute_federal_income_tax((safe_magi - total_itemized).max(0.0), brackets);
    let itemizing_tax_savings = (fed_std_tax - fed_item_tax).max(0.0);

    let cap_zone = if safe_magi >= phaseout_end {
        "floor"
    } else if safe_magi > phaseout_start {
        "cliff"
    } else {
        "full"
    };

    let cliff_active = recommends_itemizing
        && safe_magi >= phaseout_start
        && safe_magi < phaseout_end
        && safe_salt >= effective_salt_cap;

    let torpedo_surtax_rate = if cliff_active {
        statutory_marginal_rate * phaseout_rate
    } else {
        0.0
    };
    let effective_marginal_rate = statutory_marginal_rate + torpedo_surtax_rate;
    let cap_retained_pct = (effective_salt_cap / base_cap) * 100.0;

    json!({
        "status": resolved,
        "statusLabel": label,
        "magi": json_num(safe_magi),
        "saltPaid": json_num(safe_salt),
        "otherItemized": json_num(safe_other),
        "spouseItemizes": spouse_itemizes_active,
        "mustItemize": spouse_itemizes_active,
        "baseCap": json_num(base_cap),
        "floor": json_num(floor),
        "phaseoutStart": json_num(phaseout_start),
        "phaseoutEnd": json_num(phaseout_end),
        "phaseoutRate": json_num(phaseout_rate),
        "excessMagi": json_num(excess_magi),
        "effectiveSaltCap": json_num(effective_salt_cap),
        "deductibleSalt": json_num(deductible_salt),
        "saltLostToPhaseout": json_num(salt_lost_to_phaseout),
        "saltDisallowedTotal": json_num(salt_disallowed_total),
        "totalItemized": json_num(total_itemized),
        "standardDeduction": json_num(standard_deduction),
        "recommendsItemizing": recommends_itemizing,
        "deductionUsed": json_num(deduction_used),
        "itemizingAdvantage": json_num(itemizing_advantage),
        "itemizingTaxSavings": json_num(itemizing_tax_savings),
        "taxableIncome": json_num(taxable_income),
        "federalTax": json_num(fed_used_tax),
        "statutoryMarginalRate": json_num(statutory_marginal_rate),
        "torpedoSurtaxRate": json_num(torpedo_surtax_rate),
        "effectiveMarginalRate": json_num(effective_marginal_rate),
        "cliffActive": cliff_active,
        "capZone": cap_zone,
        "capRetainedPct": json_num(cap_retained_pct),
    })
}

pub fn compare_payroll(args: &Value) -> Value {
    let safe_profit = sanitize_non_negative(f64_arg(args, "profit", 0.0));
    let safe_salary = sanitize_non_negative(f64_arg(args, "salary", 0.0));
    let safe_fees = sanitize_non_negative(f64_arg(args, "fees", 0.0));
    let raw_thr = f64_arg(args, "threshold", 200_000.0);
    let safe_threshold = if raw_thr.is_finite() && raw_thr >= 0.0 {
        raw_thr
    } else {
        200_000.0
    };
    let state = str_arg(args, "state", "none");
    let is_sstb = bool_arg(args, "isSSTB", false);

    let profile = filing_profile_by_threshold(safe_threshold);
    let earnings = safe_profit * 0.9235;
    let add_med = |inc: f64| (inc - safe_threshold).max(0.0) * 0.009;

    let base_se_tax = if earnings < 400.0 {
        0.0
    } else {
        earnings.min(SOCIAL_SECURITY_LIMIT) * 0.124 + earnings * 0.029
    };
    let se_tax = if earnings < 400.0 {
        0.0
    } else {
        base_se_tax + add_med(earnings)
    };
    let ded_half_se = base_se_tax / 2.0;

    let employer_fica = safe_salary.min(SOCIAL_SECURITY_LIMIT) * 0.062 + safe_salary * 0.0145;
    let payroll_tax = employer_fica * 2.0 + add_med(safe_salary);
    let futa = if safe_salary > 0.0 {
        safe_salary.min(FUTA_WAGE_BASE) * FUTA_RATE
    } else {
        0.0
    };

    let corporate_balance = safe_profit - safe_salary - safe_fees - employer_fica;
    let k1_before_state = corporate_balance - futa;

    let state_entity_tax = match state {
        "ca" => CA_MIN_FRANCHISE_TAX.max(k1_before_state.max(0.0) * CA_SCORP_RATE),
        "nyc" => k1_before_state.max(0.0) * NYC_GCT_RATE,
        "il" => k1_before_state.max(0.0) * IL_PPRT_RATE,
        _ => 0.0,
    };
    let k1_profit = k1_before_state - state_entity_tax;

    let sole_qbi_base = (safe_profit - ded_half_se).max(0.0);
    let sole_taxable_before_qbi =
        (safe_profit - ded_half_se - profile.standard_deduction).max(0.0);
    let sole_qbi =
        compute_qbi_deduction(sole_qbi_base, sole_taxable_before_qbi, 0.0, &profile, is_sstb);
    let (sole_fed_tax, sole_fed_marg) =
        compute_federal_income_tax((sole_taxable_before_qbi - sole_qbi).max(0.0), profile.brackets);

    let scorp_agi = safe_salary + k1_profit;
    let scorp_taxable_before_qbi = (scorp_agi - profile.standard_deduction).max(0.0);
    let scorp_qbi = compute_qbi_deduction(
        k1_profit.max(0.0),
        scorp_taxable_before_qbi,
        safe_salary,
        &profile,
        is_sstb,
    );
    let (scorp_fed_tax, scorp_fed_marg) = compute_federal_income_tax(
        (scorp_taxable_before_qbi - scorp_qbi).max(0.0),
        profile.brackets,
    );

    let sole_total = se_tax + sole_fed_tax;
    let scorp_total = payroll_tax + safe_fees + futa + state_entity_tax + scorp_fed_tax;
    let net_savings = sole_total - scorp_total;

    json!({
        "selfEmploymentTax": json_num(se_tax),
        "payrollTax": json_num(payroll_tax),
        "difference": json_num(se_tax - payroll_tax - safe_fees),
        "corporateBalance": json_num(corporate_balance),
        "futa": json_num(futa),
        "state": state,
        "isSSTB": is_sstb,
        "stateEntityTax": json_num(state_entity_tax),
        "k1BeforeState": json_num(k1_before_state),
        "k1Profit": json_num(k1_profit),
        "solePropQbi": json_num(sole_qbi),
        "scorpQbi": json_num(scorp_qbi),
        "qbiDelta": json_num(scorp_qbi - sole_qbi),
        "solePropIncomeTax": json_num(sole_fed_tax),
        "scorpIncomeTax": json_num(scorp_fed_tax),
        "incomeTaxDelta": json_num(scorp_fed_tax - sole_fed_tax),
        "marginalRate": json_num(sole_fed_marg.max(scorp_fed_marg)),
        "solePropTaxableBeforeQbi": json_num(sole_taxable_before_qbi),
        "qbiThreshold": json_num(profile.qbi_threshold),
        "qbiPhaseOutEnd": json_num(profile.qbi_threshold + profile.qbi_phase_in),
        "solePropTotalCost": json_num(sole_total),
        "scorpTotalCost": json_num(scorp_total),
        "netSavings": json_num(net_savings),
    })
}

pub fn compute_safe_harbor_2026(args: &Value) -> Value {
    let net_se = sanitize_non_negative(f64_arg(args, "netSelfEmploymentIncome", 0.0));
    let w2 = sanitize_non_negative(f64_arg(args, "otherW2Wages", 0.0));
    let prior_agi = sanitize_non_negative(f64_arg(args, "priorYearAGI", 0.0));
    let prior_tax = sanitize_non_negative(f64_arg(args, "priorYearTotalTax", 0.0));
    let withholding = sanitize_non_negative(f64_arg(args, "annualWithholding", 0.0));
    let apply_qbi = bool_arg(args, "applyQbiDeduction", true);
    let is_sstb = bool_arg(args, "isSSTB", false);
    let (resolved, profile) = safe_harbor_profile(str_arg(args, "filingStatus", "single"));

    let net_earnings_se = net_se * 0.9235;
    let (base_se, add_med) = if net_earnings_se < 400.0 {
        (
            0.0,
            (w2 - profile.additional_medicare_threshold).max(0.0) * 0.009,
        )
    } else {
        let ss_room = (SOCIAL_SECURITY_LIMIT - w2).max(0.0);
        let ss_tax = net_earnings_se.min(ss_room) * 0.124;
        let med_tax = net_earnings_se * 0.029;
        let combined = w2 + net_earnings_se;
        (
            ss_tax + med_tax,
            (combined - profile.additional_medicare_threshold).max(0.0) * 0.009,
        )
    };
    let total_se = base_se + add_med;
    let ded_half_se = base_se / 2.0;

    let est_agi = (w2 + net_se - ded_half_se).max(0.0);
    let taxable_before_qbi = (est_agi - profile.standard_deduction).max(0.0);
    let qbi = if apply_qbi {
        compute_qbi_deduction(
            (net_se - ded_half_se).max(0.0),
            taxable_before_qbi,
            0.0,
            &profile,
            is_sstb,
        )
    } else {
        0.0
    };
    let taxable = (taxable_before_qbi - qbi).max(0.0);
    let (fed_tax, marginal_rate) = compute_federal_income_tax(taxable, profile.brackets);
    let est_curr_tax = fed_tax + total_se;

    let high_agi_thr = if resolved == "mfs" { 75_000.0 } else { 150_000.0 };
    let prior_mult = if prior_agi > high_agi_thr { 1.10 } else { 1.00 };
    let prior_target = prior_tax * prior_mult;
    let curr_target = est_curr_tax * 0.90;

    let est_balance_due = (est_curr_tax - withholding).max(0.0);
    let de_minimis_exempt = est_balance_due < 1_000.0;
    let required_annual = prior_target.min(curr_target);

    let (gov_method, gov_label) = if de_minimis_exempt {
        ("de-minimis-exempt", "Exempt (< $1,000 Balance Due)")
    } else if curr_target < prior_target {
        ("current-year-90", "90% Current-Year Estimated Tax")
    } else if prior_mult > 1.0 {
        ("prior-year-110", "110% Prior-Year Tax (High-AGI Rule)")
    } else {
        ("prior-year-100", "100% Prior-Year Tax (IRC §6654)")
    };

    let remaining_annual = if de_minimis_exempt {
        0.0
    } else {
        (required_annual - withholding).max(0.0)
    };
    let quarterly = remaining_annual / 4.0;
    let est_remaining_after = (est_curr_tax - withholding - remaining_annual).max(0.0);

    let schedule = [
        ("2026-Q1", "Q1 2026", "Apr 15, 2026", "2026-04-15", 25, 30),
        ("2026-Q2", "Q2 2026", "Jun 15, 2026", "2026-06-15", 25, 40),
        ("2026-Q3", "Q3 2026", "Sep 15, 2026", "2026-09-15", 25, 0),
        ("2026-Q4", "Q4 2026", "Jan 15, 2027", "2027-01-15", 25, 30),
    ];
    let installments: Vec<Value> = schedule
        .iter()
        .map(|&(id, q, lbl, iso, fed_pct, ca_pct)| {
            json!({
                "id": id,
                "quarter": q,
                "dueDateLabel": lbl,
                "isoDate": iso,
                "federalSharePct": fed_pct,
                "californiaSharePct": ca_pct,
                "federalAmount": json_num(quarterly),
            })
        })
        .collect();

    json!({
        "filingStatus": resolved,
        "netEarningsSE": json_num(net_earnings_se),
        "baseSelfEmploymentTax": json_num(base_se),
        "additionalMedicareTax": json_num(add_med),
        "totalSelfEmploymentTax": json_num(total_se),
        "deductibleHalfSE": json_num(ded_half_se),
        "estimatedAGI": json_num(est_agi),
        "qbiDeduction": json_num(qbi),
        "taxableIncome": json_num(taxable),
        "federalIncomeTax": json_num(fed_tax),
        "marginalRate": json_num(marginal_rate),
        "estimatedCurrentYearTotalTax": json_num(est_curr_tax),
        "highIncomePriorAgiThreshold": json_num(high_agi_thr),
        "priorYearMultiplier": json_num(prior_mult),
        "priorYearSafeHarborTarget": json_num(prior_target),
        "currentYearSafeHarborTarget": json_num(curr_target),
        "requiredAnnualSafeHarbor": json_num(required_annual),
        "governingMethod": gov_method,
        "governingMethodLabel": gov_label,
        "deMinimisExempt": de_minimis_exempt,
        "remainingAnnualSafeHarbor": json_num(remaining_annual),
        "quarterlyPayment": json_num(quarterly),
        "estimatedRemainingBalanceAfterSafeHarbor": json_num(est_remaining_after),
        "installments": installments,
    })
}

pub fn calculate_jan15_penalty_2026(args: &Value) -> Value {
    let sh = compute_safe_harbor_2026(args);
    let q1 = sanitize_non_negative(f64_arg(args, "q1Paid", 0.0));
    let q2 = sanitize_non_negative(f64_arg(args, "q2Paid", 0.0));
    let q3 = sanitize_non_negative(f64_arg(args, "q3Paid", 0.0));
    let total_q1_q3 = q1 + q2 + q3;
    let withholding = sanitize_non_negative(f64_arg(args, "annualWithholding", 0.0));

    let de_minimis = sh["deMinimisExempt"].as_bool().unwrap_or(false);
    let req_annual = if de_minimis {
        0.0
    } else {
        sh["requiredAnnualSafeHarbor"].as_f64().unwrap_or(0.0)
    };
    let req_q = req_annual / 4.0;
    let wh_q = withholding / 4.0;

    let bal1 = (wh_q + q1) - req_q;
    let under1 = (-bal1).max(0.0);
    let bal2 = bal1 + (wh_q + q2) - req_q;
    let under2 = (-bal2).max(0.0);
    let bal3 = bal2 + (wh_q + q3) - req_q;
    let under3 = (-bal3).max(0.0);

    let rem_due = if de_minimis {
        0.0
    } else {
        (req_annual - withholding - total_q1_q3).max(0.0)
    };
    let planned_q4 = match args.get("q4PlannedPayment") {
        Some(v) if !v.is_null() && v.as_str() != Some("") => {
            sanitize_non_negative(f64_arg(args, "q4PlannedPayment", rem_due))
        }
        _ => rem_due,
    };
    let q4_shortfall = (rem_due - planned_q4).max(0.0);

    let (days, q2_r, q3_r, q4_r, q1_27_r) = (365.0, 0.06, 0.07, 0.07, 0.08);
    let pen_dec31 = under1 * q2_r * (61.0 / days)
        + under2 * q2_r * (15.0 / days)
        + under2 * q3_r * (77.0 / days)
        + under3 * q3_r * (15.0 / days)
        + under3 * q4_r * (92.0 / days);
    let pen_jan1_15 = under3 * q1_27_r * (15.0 / days);
    let pen_jan15_apr15_skip = rem_due * q1_27_r * (90.0 / days);
    let pen_jan15_apr15_plan = q4_shortfall * q1_27_r * (90.0 / days);

    let pen_pay_jan15 = pen_dec31 + pen_jan1_15;
    let pen_with_plan = pen_pay_jan15 + pen_jan15_apr15_plan;
    let pen_skip_apr15 = pen_pay_jan15 + pen_jan15_apr15_skip;

    let rate_basis = if q4_shortfall > 0.0 {
        q4_shortfall
    } else {
        rem_due
    };
    let daily7 = (rate_basis * q4_r) / days;
    let monthly7 = daily7 * 30.0;
    let daily8 = (rate_basis * q1_27_r) / days;
    let monthly8 = daily8 * 30.0;

    let est_curr_tax = sh["estimatedCurrentYearTotalTax"].as_f64().unwrap_or(0.0);
    let est_apr15_true_up = (est_curr_tax - withholding - total_q1_q3 - planned_q4).max(0.0);

    json!({
        "safeHarbor": sh,
        "filingStatus": sh["filingStatus"],
        "q1Paid": json_num(q1),
        "q2Paid": json_num(q2),
        "q3Paid": json_num(q3),
        "totalEstimatedPaidQ1ToQ3": json_num(total_q1_q3),
        "annualWithholding": json_num(withholding),
        "requiredAnnualSafeHarbor": json_num(req_annual),
        "requiredPerQuarter": json_num(req_q),
        "underpaymentQ1": json_num(under1),
        "underpaymentQ2": json_num(under2),
        "underpaymentQ3": json_num(under3),
        "remainingDueByJan15": json_num(rem_due),
        "plannedQ4Payment": json_num(planned_q4),
        "q4ShortfallAfterPlanned": json_num(q4_shortfall),
        "estimatedApr15TrueUpAfterPlanned": json_num(est_apr15_true_up),
        "accruedPenaltyThroughDec31": json_num(pen_dec31),
        "penJan01Jan15OnArrears": json_num(pen_jan1_15),
        "penJan15Apr15WithPlanned": json_num(pen_jan15_apr15_plan),
        "penJan15Apr15IfSkipped": json_num(pen_jan15_apr15_skip),
        "penaltyIfPayFullByDec31": json_num(pen_dec31),
        "penaltyIfPayFullByJan15": json_num(pen_pay_jan15),
        "penaltyWithPlannedPayment": json_num(pen_with_plan),
        "penaltyIfSkipJan15UntilApr15": json_num(pen_skip_apr15),
        "penaltySavedByPayingByJan15": json_num(pen_jan15_apr15_skip),
        "extraSavingsPayingByDec31": json_num(pen_jan1_15),
        "rateBasisBalance": json_num(rate_basis),
        "dailyPenaltyAt7Pct": json_num(daily7),
        "monthlyPenaltyAt7Pct": json_num(monthly7),
        "dailyPenaltyAt8Pct": json_num(daily8),
        "monthlyPenaltyAt8Pct": json_num(monthly8),
        "dailyPenaltyDelta7To8": json_num(daily8 - daily7),
        "monthlyPenaltyDelta7To8": json_num(monthly8 - monthly7),
        "rate2026Q2": json_num(q2_r),
        "rate2026Q4": json_num(q4_r),
        "rate2027Q1": json_num(q1_27_r),
        "quarterBreakdown": [
            { "quarter": "Q1 2026", "dueDate": "Apr 15, 2026", "required": json_num(req_q), "credited": json_num(wh_q + q1), "cumulativeShortfall": json_num(under1) },
            { "quarter": "Q2 2026", "dueDate": "Jun 15, 2026", "required": json_num(req_q), "credited": json_num(wh_q + q2), "cumulativeShortfall": json_num(under2) },
            { "quarter": "Q3 2026", "dueDate": "Sep 15, 2026", "required": json_num(req_q), "credited": json_num(wh_q + q3), "cumulativeShortfall": json_num(under3) },
            { "quarter": "Q4 2026", "dueDate": "Jan 15, 2027", "required": json_num(req_q), "credited": json_num(wh_q + planned_q4), "cumulativeShortfall": json_num(q4_shortfall) },
        ],
    })
}

fn future_value_annual(annual_contrib: f64, annual_rate: f64, years: i32) -> f64 {
    if annual_contrib <= 0.0 || years <= 0 {
        return 0.0;
    }
    if annual_rate == 0.0 {
        return annual_contrib * (years as f64);
    }
    annual_contrib * (((1.0 + annual_rate).powi(years) - 1.0) / annual_rate)
}

pub fn calculate_mega_backdoor_roth(args: &Value) -> Value {
    let safe_age = sanitize_non_negative(f64_arg(args, "age", 0.0))
        .floor()
        .min(120.0);
    let safe_salary = sanitize_non_negative(f64_arg(args, "salary", 0.0));
    let safe_emp = sanitize_non_negative(f64_arg(args, "employeeDeferral", 0.0));
    let safe_match = sanitize_non_negative(f64_arg(args, "employerMatch", 0.0));
    let safe_ret_pct = sanitize_non_negative(f64_arg(args, "annualReturn", 7.0)).min(100.0);
    let safe_rate = safe_ret_pct / 100.0;
    let prior_fica = str_arg(args, "priorFicaOver150k", "auto");

    let (catch_up_limit, catch_up_tier) = if (60.0..=63.0).contains(&safe_age) {
        (CATCH_UP_60_63, "super-60-63")
    } else if safe_age >= 50.0 {
        (CATCH_UP_50, "standard-50")
    } else {
        (0.0, "none")
    };

    let eff_415c = safe_salary.min(LIMIT_415C);
    let total_max = safe_salary.min(LIMIT_415C + catch_up_limit);
    let max_elective = safe_salary.min(LIMIT_402G + catch_up_limit);
    let elective_over = (safe_emp - max_elective).max(0.0);
    let valid_emp = safe_emp.min(max_elective);

    let base_elective_used = valid_emp.min(LIMIT_402G);
    let catch_up_used = (valid_emp - LIMIT_402G).max(0.0);
    let unused_elective = (safe_salary.min(LIMIT_402G) - base_elective_used).max(0.0);
    let unused_catch_up = ((safe_salary - LIMIT_402G).max(0.0).min(catch_up_limit) - catch_up_used).max(0.0);

    let sec_415c_used = base_elective_used + safe_match;
    let sec_415c_exceeded = (sec_415c_used - eff_415c).max(0.0);
    let comp_rem = (safe_salary - valid_emp - safe_match).max(0.0);
    let mega_space = (eff_415c - sec_415c_used).min(comp_rem).max(0.0);

    let total_before = valid_emp + safe_match;
    let total_with = total_before + mega_space;

    let is_high_earner = match prior_fica {
        "yes" => true,
        "no" => false,
        _ => safe_salary > ROTH_CATCH_UP_FICA_THRESHOLD,
    };
    let mandatory_roth = catch_up_limit > 0.0 && is_high_earner;
    let comp_cap_exceeded = safe_salary > COMP_LIMIT_401A17;

    let proj10 = future_value_annual(mega_space, safe_rate, 10);
    let proj20 = future_value_annual(mega_space, safe_rate, 20);
    let growth10 = (proj10 - mega_space * 10.0).max(0.0);
    let growth20 = (proj20 - mega_space * 20.0).max(0.0);
    let single10 = mega_space * (1.0 + safe_rate).powi(10);
    let single20 = mega_space * (1.0 + safe_rate).powi(20);

    json!({
        "age": json_num(safe_age),
        "salary": json_num(safe_salary),
        "employeeDeferral": json_num(safe_emp),
        "employerMatch": json_num(safe_match),
        "annualReturn": json_num(safe_ret_pct),
        "limit415c": json_num(LIMIT_415C),
        "limit402g": json_num(LIMIT_402G),
        "compLimit401a17": json_num(COMP_LIMIT_401A17),
        "rothCatchUpFicaThreshold": json_num(ROTH_CATCH_UP_FICA_THRESHOLD),
        "catchUpLimit": json_num(catch_up_limit),
        "catchUpTier": catch_up_tier,
        "effective415cCap": json_num(eff_415c),
        "totalMaxContribution": json_num(total_max),
        "maxElectiveTotal": json_num(max_elective),
        "validEmployeeDeferral": json_num(valid_emp),
        "electiveOverLimit": json_num(elective_over),
        "baseElectiveUsed": json_num(base_elective_used),
        "catchUpUsed": json_num(catch_up_used),
        "unusedElectiveSpace": json_num(unused_elective),
        "unusedCatchUpSpace": json_num(unused_catch_up),
        "section415cUsed": json_num(sec_415c_used),
        "section415cExceeded": json_num(sec_415c_exceeded),
        "megaBackdoorSpace": json_num(mega_space),
        "totalPlannedBeforeMega": json_num(total_before),
        "totalPlannedWithMega": json_num(total_with),
        "mandatoryRothCatchUp": mandatory_roth,
        "compCapExceeded": comp_cap_exceeded,
        "projected10Yr": json_num(proj10),
        "projected20Yr": json_num(proj20),
        "projected10YrGrowth": json_num(growth10),
        "projected20YrGrowth": json_num(growth20),
        "singleContribution10Yr": json_num(single10),
        "singleContribution20Yr": json_num(single20),
    })
}

pub fn calculate_mileage_2026(args: &Value) -> Value {
    let safe_h1 = sanitize_non_negative(f64_arg(args, "h1Miles", 0.0));
    let safe_h2 = sanitize_non_negative(f64_arg(args, "h2Miles", 0.0));
    let safe_marg = sanitize_non_negative(f64_arg(args, "marginalRate", 0.24)).min(0.37);
    let entity = str_arg(args, "entityType", "schedule-c");
    let above_ss = bool_arg(args, "aboveSocialSecurityCap", false);

    let h1_ded = safe_h1 * MILEAGE_H1_RATE;
    let h2_ded = safe_h2 * MILEAGE_H2_RATE;
    let total_miles = safe_h1 + safe_h2;
    let total_ded = h1_ded + h2_ded;
    let blended = if total_miles > 0.0 {
        total_ded / total_miles
    } else {
        MILEAGE_H2_RATE
    };

    let is_sched_c = entity == "schedule-c";
    let eff_se_rate = if is_sched_c {
        if above_ss {
            0.9235 * 0.029
        } else {
            0.9235 * 0.153
        }
    } else {
        0.0
    };
    let se_savings = total_ded * eff_se_rate;
    let fed_savings = total_ded * safe_marg;

    json!({
        "h1Miles": json_num(safe_h1),
        "h2Miles": json_num(safe_h2),
        "totalMiles": json_num(total_miles),
        "h1Rate": json_num(MILEAGE_H1_RATE),
        "h2Rate": json_num(MILEAGE_H2_RATE),
        "blendedRate": json_num(blended),
        "h1Deduction": json_num(h1_ded),
        "h2Deduction": json_num(h2_ded),
        "totalDeduction": json_num(total_ded),
        "entityType": if is_sched_c { "schedule-c" } else { "scorp-accountable" },
        "seTaxSavings": json_num(se_savings),
        "federalIncomeTaxSavings": json_num(fed_savings),
        "estimatedFederalSavings": json_num(se_savings + fed_savings),
    })
}
