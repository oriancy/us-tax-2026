export const SOCIAL_SECURITY_LIMIT = 184_500;
export const FUTA_WAGE_BASE = 7_000;
export const FUTA_RATE = 0.006;
export const CA_SCORP_RATE = 0.015;
export const CA_MIN_FRANCHISE_TAX = 800;
export const NYC_GCT_RATE = 0.0885;
export const IL_PPRT_RATE = 0.015;
export const IL_FLAT_INCOME_TAX_RATE = 0.0495;
export const TX_FRANCHISE_NO_TAX_DUE_2026 = 2_650_000;
export const QBI_ACTIVE_MIN_DEDUCTION_2026 = 400;
export const QBI_ACTIVE_MIN_INCOME_2026 = 1_000;

function sanitizeNonNegative(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

// 2026 OBBBA (Pub. L. 119-21) 1099 reporting thresholds & IRS Standard Mileage Rates (Notice 2026-10 / Announcement 2026-11).
export const THRESHOLDS_1099_2026 = {
  necMisc: 2_000,
  kAmount: 20_000,
  kTransactions: 200,
  statute: 'Pub. L. 119-21 (OBBBA)',
};

export const MILEAGE_RATES_2026 = {
  h1Rate: 0.725,
  h2Rate: 0.76,
  h2EffectiveDate: '2026-07-01',
  h1Source: 'IRS Notice 2026-10',
  h2Source: 'IRS Announcement 2026-11',
};

// 2026 IRS Rev. Proc. 2025-32 & Pub. L. 119-21 (OBBBA) parameters keyed by Additional Medicare threshold.
export const FILING_PROFILES_2026 = {
  200_000: {
    status: 'single',
    standardDeduction: 16_100,
    qbiThreshold: 201_750,
    qbiPhaseIn: 75_000,
    brackets: [
      [12_400, 0.10],
      [50_400, 0.12],
      [105_700, 0.22],
      [201_775, 0.24],
      [256_225, 0.32],
      [640_600, 0.35],
      [Infinity, 0.37],
    ],
  },
  250_000: {
    status: 'mfj',
    standardDeduction: 32_200,
    qbiThreshold: 403_500,
    qbiPhaseIn: 150_000,
    brackets: [
      [24_800, 0.10],
      [100_800, 0.12],
      [211_400, 0.22],
      [403_550, 0.24],
      [512_450, 0.32],
      [768_700, 0.35],
      [Infinity, 0.37],
    ],
  },
  125_000: {
    status: 'mfs',
    standardDeduction: 16_100,
    qbiThreshold: 201_775,
    qbiPhaseIn: 75_000,
    brackets: [
      [12_400, 0.10],
      [50_400, 0.12],
      [105_700, 0.22],
      [201_775, 0.24],
      [256_225, 0.32],
      [384_350, 0.35],
      [Infinity, 0.37],
    ],
  },
};

function getFilingProfile(threshold) {
  return FILING_PROFILES_2026[threshold] ?? FILING_PROFILES_2026[200_000];
}

function computeFederalIncomeTax(taxableIncome, brackets) {
  if (taxableIncome <= 0) return { tax: 0, marginalRate: brackets[0][1] };
  let tax = 0;
  let prev = 0;
  let marginalRate = brackets[0][1];
  for (const [cap, rate] of brackets) {
    if (taxableIncome <= prev) break;
    tax += (Math.min(taxableIncome, cap) - prev) * rate;
    marginalRate = rate;
    prev = cap;
  }
  return { tax, marginalRate };
}

// 26 U.S.C. §199A (permanent 20% post-OBBBA, §199A(a)(2) net capital gain cap, §199A(b)(2) W-2/UBIA, §199A(i) $400 active minimum) & IRS Form 8995-A Schedule A.
function computeQbiDeduction({
  qbiIncome,
  taxableIncomeBeforeQbi,
  w2Wages = 0,
  ubiaProperty = 0,
  netCapitalGains = 0,
  materiallyParticipates = true,
  profile,
  isSSTB = false,
}) {
  const safeQbi = sanitizeNonNegative(qbiIncome);
  const safeTaxable = sanitizeNonNegative(taxableIncomeBeforeQbi);
  if (safeQbi <= 0 || safeTaxable <= 0) return 0;

  const safeW2 = sanitizeNonNegative(w2Wages);
  const safeUbia = sanitizeNonNegative(ubiaProperty);
  const safeNetCapGains = sanitizeNonNegative(netCapitalGains);
  const activeMaterial = materiallyParticipates !== false;

  const base20 = safeQbi * 0.20;
  // 26 U.S.C. §199A(b)(2)(B): greater of 50% of W-2 wages OR 25% of W-2 wages + 2.5% of UBIA of qualified property
  const wagePropertyCap = Math.max(safeW2 * 0.50, safeW2 * 0.25 + safeUbia * 0.025);
  const { qbiThreshold, qbiPhaseIn } = profile;

  let qbiDed;
  let activeQualifiedQbi = safeQbi;
  if (safeTaxable <= qbiThreshold) {
    qbiDed = base20;
  } else if (safeTaxable >= qbiThreshold + qbiPhaseIn) {
    qbiDed = isSSTB ? 0 : Math.min(base20, wagePropertyCap);
    activeQualifiedQbi = isSSTB ? 0 : safeQbi;
  } else {
    const ratio = (safeTaxable - qbiThreshold) / qbiPhaseIn;
    if (isSSTB) {
      const applicablePct = 1 - ratio;
      activeQualifiedQbi = safeQbi * applicablePct;
      const effBase = base20 * applicablePct;
      const effCap = wagePropertyCap * applicablePct;
      const excess = Math.max(0, effBase - effCap);
      qbiDed = effBase - excess * ratio;
    } else {
      const excess = Math.max(0, base20 - wagePropertyCap);
      qbiDed = base20 - excess * ratio;
    }
  }

  // 26 U.S.C. §199A(a)(2): overall limit = 20% of excess of taxable income over net capital gain
  const overallCap = Math.max(0, safeTaxable - safeNetCapGains) * 0.20;
  const regularQbi = Math.min(qbiDed, overallCap);

  // 26 U.S.C. §199A(i) (Pub. L. 119-21 §70105): $400 minimum deduction for active qualified business income >= $1,000
  // with material participation under §469(h), capped at taxable income if lower.
  if (activeMaterial && activeQualifiedQbi >= QBI_ACTIVE_MIN_INCOME_2026) {
    const minDeduction = Math.min(safeTaxable, QBI_ACTIVE_MIN_DEDUCTION_2026);
    return Math.max(regularQbi, minDeduction);
  }
  return regularQbi;
}

export function comparePayroll({
  profit = 0,
  salary = 0,
  fees = 0,
  threshold = 200_000,
  state = 'none',
  isSSTB = false,
} = {}) {
  const safeProfit = sanitizeNonNegative(profit);
  const safeSalary = sanitizeNonNegative(salary);
  const safeFees = sanitizeNonNegative(fees);
  const rawThreshold = Number(threshold);
  const safeThreshold = Number.isFinite(rawThreshold) && rawThreshold >= 0 ? rawThreshold : 200_000;
  const profile = getFilingProfile(safeThreshold);
  const earnings = safeProfit * 0.9235;
  const additionalMedicare = (income) => Math.max(0, income - safeThreshold) * 0.009;

  const baseSelfEmploymentTax = earnings < 400 ? 0 :
    Math.min(earnings, SOCIAL_SECURITY_LIMIT) * 0.124 + earnings * 0.029;
  const selfEmploymentTax = earnings < 400 ? 0 :
    baseSelfEmploymentTax + additionalMedicare(earnings);
  const deductibleHalfSE = baseSelfEmploymentTax / 2;

  const employerFica = Math.min(safeSalary, SOCIAL_SECURITY_LIMIT) * 0.062 + safeSalary * 0.0145;
  const payrollTax = employerFica * 2 + additionalMedicare(safeSalary);
  const futa = safeSalary > 0 ? Math.min(safeSalary, FUTA_WAGE_BASE) * FUTA_RATE : 0;

  const corporateBalance = safeProfit - safeSalary - safeFees - employerFica;
  const k1BeforeState = corporateBalance - futa;

  let stateEntityTax = 0;
  if (state === 'ca') {
    stateEntityTax = Math.max(CA_MIN_FRANCHISE_TAX, Math.max(0, k1BeforeState) * CA_SCORP_RATE);
  } else if (state === 'nyc') {
    stateEntityTax = Math.max(0, k1BeforeState) * NYC_GCT_RATE;
  } else if (state === 'il') {
    stateEntityTax = Math.max(0, k1BeforeState) * IL_PPRT_RATE;
  }

  const k1Profit = k1BeforeState - stateEntityTax;

  // Sole Prop federal income tax & QBI §199A (0 W-2 wages)
  const solePropQbiBase = Math.max(0, safeProfit - deductibleHalfSE);
  const solePropTaxableBeforeQbi = Math.max(0, safeProfit - deductibleHalfSE - profile.standardDeduction);
  const solePropQbi = computeQbiDeduction({
    qbiIncome: solePropQbiBase,
    taxableIncomeBeforeQbi: solePropTaxableBeforeQbi,
    w2Wages: 0,
    profile,
    isSSTB,
  });
  const solePropFed = computeFederalIncomeTax(
    Math.max(0, solePropTaxableBeforeQbi - solePropQbi),
    profile.brackets,
  );

  // S-Corp federal income tax & QBI §199A(c)(4)(A) (W-2 salary excluded from QBI base)
  const scorpAgi = safeSalary + k1Profit;
  const scorpTaxableBeforeQbi = Math.max(0, scorpAgi - profile.standardDeduction);
  const scorpQbi = computeQbiDeduction({
    qbiIncome: Math.max(0, k1Profit),
    taxableIncomeBeforeQbi: scorpTaxableBeforeQbi,
    w2Wages: safeSalary,
    profile,
    isSSTB,
  });
  const scorpFed = computeFederalIncomeTax(
    Math.max(0, scorpTaxableBeforeQbi - scorpQbi),
    profile.brackets,
  );

  const solePropTotalCost = selfEmploymentTax + solePropFed.tax;
  const scorpTotalCost = payrollTax + safeFees + futa + stateEntityTax + scorpFed.tax;
  const netSavings = solePropTotalCost - scorpTotalCost;

  return {
    // Existing baseline fields preserved verbatim for backwards compatibility
    selfEmploymentTax,
    payrollTax,
    difference: selfEmploymentTax - payrollTax - safeFees,
    corporateBalance,
    // 2026 QBI §199A, federal income tax, FUTA & state entity tax fields
    futa,
    state,
    isSSTB,
    stateEntityTax,
    k1BeforeState,
    k1Profit,
    solePropQbi,
    scorpQbi,
    qbiDelta: scorpQbi - solePropQbi,
    solePropIncomeTax: solePropFed.tax,
    scorpIncomeTax: scorpFed.tax,
    incomeTaxDelta: scorpFed.tax - solePropFed.tax,
    marginalRate: Math.max(solePropFed.marginalRate, scorpFed.marginalRate),
    solePropTaxableBeforeQbi,
    qbiThreshold: profile.qbiThreshold,
    qbiPhaseOutEnd: profile.qbiThreshold + profile.qbiPhaseIn,
    solePropTotalCost,
    scorpTotalCost,
    netSavings,
  };
}

export function compareLiquidity({
  cash = 0,
  portfolio = 0,
  basisShare = 0,
  taxRate = 0,
  apr = 0,
  years = 0,
  decline = 0,
  lenderLimit = 0,
} = {}) {
  const safeCash = sanitizeNonNegative(cash);
  const safePortfolio = sanitizeNonNegative(portfolio);
  const safeBasis = Math.min(100, sanitizeNonNegative(basisShare));
  const safeTaxRate = Math.min(99.9, sanitizeNonNegative(taxRate));
  const safeApr = sanitizeNonNegative(apr);
  const safeYears = sanitizeNonNegative(years);
  const safeDecline = Math.min(100, sanitizeNonNegative(decline));
  const safeLenderLimit = Math.min(100, sanitizeNonNegative(lenderLimit));
  const taxPerDollar = (1 - safeBasis / 100) * safeTaxRate / 100;
  const denominator = Math.max(1e-9, 1 - taxPerDollar);
  const grossSale = safeCash / denominator;
  const stressedCollateral = safePortfolio * (1 - safeDecline / 100);
  const borrowingCapacity = stressedCollateral * safeLenderLimit / 100;
  return {
    grossSale,
    saleTax: grossSale - safeCash,
    interest: safeCash * safeApr / 100 * safeYears,
    shortfall: Math.max(0, safeCash - borrowingCapacity),
    saleFeasible: grossSale <= safePortfolio,
    loanFeasible: safeCash <= safePortfolio * safeLenderLimit / 100,
  };
}

// --- 2026 SALT Deduction Cliff (Pub. L. 119-21 §70120 / IRC §164(b)(6)-(7) & IRS Rev. Proc. 2025-32) ---
export const SALT_RULES_2026 = {
  phaseoutRate: 0.30,
  mfsEffectivePhaseoutRate: 0.15,
  profiles: {
    mfj: {
      label: 'Married filing jointly',
      baseCap: 40_400,
      floor: 10_000,
      phaseoutStart: 505_000,
      phaseoutRate: 0.30,
      standardDeduction: 32_200,
      brackets: FILING_PROFILES_2026[250_000].brackets,
    },
    single: {
      label: 'Single',
      baseCap: 40_400,
      floor: 10_000,
      phaseoutStart: 505_000,
      phaseoutRate: 0.30,
      standardDeduction: 16_100,
      brackets: FILING_PROFILES_2026[200_000].brackets,
    },
    hoh: {
      label: 'Head of household',
      baseCap: 40_400,
      floor: 10_000,
      phaseoutStart: 505_000,
      phaseoutRate: 0.30,
      standardDeduction: 24_150,
      brackets: [
        [17_700, 0.10],
        [67_450, 0.12],
        [105_700, 0.22],
        [201_750, 0.24],
        [256_200, 0.32],
        [640_600, 0.35],
        [Infinity, 0.37],
      ],
    },
    mfs: {
      label: 'Married filing separately',
      baseCap: 20_200,
      floor: 5_000,
      phaseoutStart: 252_500,
      phaseoutRate: 0.15,
      standardDeduction: 16_100,
      brackets: FILING_PROFILES_2026[125_000].brackets,
    },
  },
};

export function calculateSaltCliff({
  magi,
  saltPaid,
  otherItemized = 0,
  status = 'mfj',
  spouseItemizes = false,
} = {}) {
  const safeMagi = sanitizeNonNegative(magi);
  const safeSalt = sanitizeNonNegative(saltPaid);
  const safeOther = sanitizeNonNegative(otherItemized);
  const resolvedStatus = SALT_RULES_2026.profiles[status] ? status : 'mfj';
  const profile = SALT_RULES_2026.profiles[resolvedStatus];
  const phaseoutRate = profile.phaseoutRate ?? SALT_RULES_2026.phaseoutRate;
  const phaseoutEnd = profile.phaseoutStart + (profile.baseCap - profile.floor) / phaseoutRate;

  const excessMagi = Math.max(0, safeMagi - profile.phaseoutStart);
  // Pub. L. 119-21 §70120 & IRS Draft 2026 Schedule A: MFS cap is 50% of the phased joint cap,
  // yielding max(10,000, 40,400 - 0.30 * max(0, MAGI - 252,500)) / 2 (effective 15% slope to $5,000 at $353,833.33).
  const effectiveSaltCap = resolvedStatus === 'mfs'
    ? Math.max(10_000, 40_400 - SALT_RULES_2026.phaseoutRate * excessMagi) / 2
    : Math.max(profile.floor, profile.baseCap - excessMagi * phaseoutRate);
  const deductibleSalt = Math.min(safeSalt, effectiveSaltCap);
  const saltBeforePhaseout = Math.min(safeSalt, profile.baseCap);
  const saltLostToPhaseout = Math.max(0, saltBeforePhaseout - deductibleSalt);
  const saltDisallowedTotal = Math.max(0, safeSalt - deductibleSalt);

  // IRS Topic 501 / IRC §63(c)(6)(A): if MFS and the other spouse itemizes, standard deduction is $0.
  const spouseItemizesActive = resolvedStatus === 'mfs' && Boolean(spouseItemizes);
  const totalItemized = deductibleSalt + safeOther;
  const standardDeduction = spouseItemizesActive ? 0 : profile.standardDeduction;
  const recommendsItemizing = spouseItemizesActive || totalItemized > standardDeduction;
  const deductionUsed = spouseItemizesActive ? totalItemized : Math.max(totalItemized, standardDeduction);
  const itemizingAdvantage = totalItemized - standardDeduction;

  const taxableIncome = Math.max(0, safeMagi - deductionUsed);
  const fedUsed = computeFederalIncomeTax(taxableIncome, profile.brackets);
  const fedStandard = computeFederalIncomeTax(Math.max(0, safeMagi - standardDeduction), profile.brackets);
  const fedItemized = computeFederalIncomeTax(Math.max(0, safeMagi - totalItemized), profile.brackets);
  const itemizingTaxSavings = Math.max(0, fedStandard.tax - fedItemized.tax);

  let capZone = 'full';
  if (safeMagi >= phaseoutEnd) {
    capZone = 'floor';
  } else if (safeMagi > profile.phaseoutStart) {
    capZone = 'cliff';
  }

  // Next $1 of MAGI triggers the SALT torpedo (30% MFJ/Single/HOH, 15% MFS) when inside [phaseoutStart, phaseoutEnd),
  // the SALT cap is binding on paid SALT, and the taxpayer is itemizing.
  const cliffActive =
    recommendsItemizing &&
    safeMagi >= profile.phaseoutStart &&
    safeMagi < phaseoutEnd &&
    safeSalt >= effectiveSaltCap;

  const statutoryMarginalRate = fedUsed.marginalRate;
  const torpedoSurtaxRate = cliffActive ? statutoryMarginalRate * phaseoutRate : 0;
  const effectiveMarginalRate = statutoryMarginalRate + torpedoSurtaxRate;
  const capRetainedPct = (effectiveSaltCap / profile.baseCap) * 100;

  return {
    status: resolvedStatus,
    statusLabel: profile.label,
    magi: safeMagi,
    saltPaid: safeSalt,
    otherItemized: safeOther,
    spouseItemizes: spouseItemizesActive,
    mustItemize: spouseItemizesActive,
    baseCap: profile.baseCap,
    floor: profile.floor,
    phaseoutStart: profile.phaseoutStart,
    phaseoutEnd,
    phaseoutRate,
    excessMagi,
    effectiveSaltCap,
    deductibleSalt,
    saltLostToPhaseout,
    saltDisallowedTotal,
    totalItemized,
    standardDeduction,
    recommendsItemizing,
    deductionUsed,
    itemizingAdvantage,
    itemizingTaxSavings,
    taxableIncome,
    federalTax: fedUsed.tax,
    statutoryMarginalRate,
    torpedoSurtaxRate,
    effectiveMarginalRate,
    cliffActive,
    capZone,
    capRetainedPct,
  };
}

// --- 2026 Mega Backdoor Roth Space (IRC §415(c), §402(g), §414(v), §401(a)(17); IRS Notice 2025-67; SECURE 2.0 §§109 & 603) ---
export const ROTH_LIMITS_2026 = {
  limit415c: 72_000,
  limit402g: 24_500,
  catchUp50: 8_000,
  catchUp60To63: 11_250,
  compLimit401a17: 360_000,
  rothCatchUpFicaThreshold: 150_000,
};

function futureValueAnnual(annualContribution, annualRate, years) {
  if (annualContribution <= 0 || years <= 0) return 0;
  if (annualRate === 0) return annualContribution * years;
  return annualContribution * (((1 + annualRate) ** years - 1) / annualRate);
}

export function calculateMegaBackdoorRoth({
  age,
  salary,
  employeeDeferral,
  employerMatch = 0,
  annualReturn = 7,
  priorFicaOver150k = 'auto',
} = {}) {
  const safeAge = Math.min(120, Math.floor(sanitizeNonNegative(age)));
  const safeSalary = sanitizeNonNegative(salary);
  const safeEmployee = sanitizeNonNegative(employeeDeferral);
  const safeEmployer = sanitizeNonNegative(employerMatch);
  const safeReturnPct = Math.min(100, sanitizeNonNegative(annualReturn));
  const safeRate = safeReturnPct / 100;

  let catchUpLimit = 0;
  let catchUpTier = 'none';
  if (safeAge >= 60 && safeAge <= 63) {
    catchUpLimit = ROTH_LIMITS_2026.catchUp60To63;
    catchUpTier = 'super-60-63';
  } else if (safeAge >= 50) {
    catchUpLimit = ROTH_LIMITS_2026.catchUp50;
    catchUpTier = 'standard-50';
  }

  // IRC §415(c)(1): lesser of $72,000 or 100% of participant's compensation.
  const effective415cCap = Math.min(safeSalary, ROTH_LIMITS_2026.limit415c);
  // IRC §414(v)(3)(A)(i): catch-up contributions are excluded from the §415(c) cap,
  // but total contributions still cannot exceed 100% of compensation.
  const totalMaxContribution = Math.min(safeSalary, ROTH_LIMITS_2026.limit415c + catchUpLimit);

  const maxElectiveTotal = Math.min(safeSalary, ROTH_LIMITS_2026.limit402g + catchUpLimit);
  const electiveOverLimit = Math.max(0, safeEmployee - maxElectiveTotal);
  const validEmployeeDeferral = Math.min(safeEmployee, maxElectiveTotal);

  const baseElectiveUsed = Math.min(validEmployeeDeferral, ROTH_LIMITS_2026.limit402g);
  const catchUpUsed = Math.max(0, validEmployeeDeferral - ROTH_LIMITS_2026.limit402g);
  const unusedElectiveSpace = Math.max(0, Math.min(safeSalary, ROTH_LIMITS_2026.limit402g) - baseElectiveUsed);
  const unusedCatchUpSpace = Math.max(0, Math.min(Math.max(0, safeSalary - ROTH_LIMITS_2026.limit402g), catchUpLimit) - catchUpUsed);

  const section415cUsed = baseElectiveUsed + safeEmployer;
  const section415cExceeded = Math.max(0, section415cUsed - effective415cCap);
  const compRemaining = Math.max(0, safeSalary - validEmployeeDeferral - safeEmployer);
  const megaBackdoorSpace = Math.max(0, Math.min(effective415cCap - section415cUsed, compRemaining));

  const totalPlannedBeforeMega = validEmployeeDeferral + safeEmployer;
  const totalPlannedWithMega = totalPlannedBeforeMega + megaBackdoorSpace;

  const isHighEarnerPriorFica =
    priorFicaOver150k === 'yes'
      ? true
      : priorFicaOver150k === 'no'
        ? false
        : safeSalary > ROTH_LIMITS_2026.rothCatchUpFicaThreshold;
  const mandatoryRothCatchUp = catchUpLimit > 0 && isHighEarnerPriorFica;
  const compCapExceeded = safeSalary > ROTH_LIMITS_2026.compLimit401a17;

  const projected10Yr = futureValueAnnual(megaBackdoorSpace, safeRate, 10);
  const projected20Yr = futureValueAnnual(megaBackdoorSpace, safeRate, 20);
  const projected10YrGrowth = Math.max(0, projected10Yr - megaBackdoorSpace * 10);
  const projected20YrGrowth = Math.max(0, projected20Yr - megaBackdoorSpace * 20);
  const singleContribution10Yr = megaBackdoorSpace * (1 + safeRate) ** 10;
  const singleContribution20Yr = megaBackdoorSpace * (1 + safeRate) ** 20;

  return {
    age: safeAge,
    salary: safeSalary,
    employeeDeferral: safeEmployee,
    employerMatch: safeEmployer,
    annualReturn: safeReturnPct,
    limit415c: ROTH_LIMITS_2026.limit415c,
    limit402g: ROTH_LIMITS_2026.limit402g,
    compLimit401a17: ROTH_LIMITS_2026.compLimit401a17,
    rothCatchUpFicaThreshold: ROTH_LIMITS_2026.rothCatchUpFicaThreshold,
    catchUpLimit,
    catchUpTier,
    effective415cCap,
    totalMaxContribution,
    maxElectiveTotal,
    validEmployeeDeferral,
    electiveOverLimit,
    baseElectiveUsed,
    catchUpUsed,
    unusedElectiveSpace,
    unusedCatchUpSpace,
    section415cUsed,
    section415cExceeded,
    megaBackdoorSpace,
    totalPlannedBeforeMega,
    totalPlannedWithMega,
    mandatoryRothCatchUp,
    compCapExceeded,
    projected10Yr,
    projected20Yr,
    projected10YrGrowth,
    projected20YrGrowth,
    singleContribution10Yr,
    singleContribution20Yr,
  };
}

// --- 2026 1099 Quarterly Estimated Tax & Safe Harbor (IRC §6654 & IRS Form 1040-ES) ---
// Exact cent-for-cent parity with LedgerAndLawIOS SafeHarbor1099Engine.swift.
export const SAFE_HARBOR_RULES_2026 = {
  seNetEarningsFactor: 0.9235,
  seMinimumEarnings: 400,
  socialSecurityLimit: SOCIAL_SECURITY_LIMIT,
  socialSecurityRate: 0.124,
  medicareRate: 0.029,
  additionalMedicareRate: 0.009,
  highAgiThreshold: 150_000,
  highAgiThresholdMFS: 75_000,
  deMinimisBalance: 1_000,
  official2026Schedule: [
    { id: '2026-Q1', quarter: 'Q1 2026', dueDateLabel: 'Apr 15, 2026', isoDate: '2026-04-15', federalSharePct: 25, californiaSharePct: 30 },
    { id: '2026-Q2', quarter: 'Q2 2026', dueDateLabel: 'Jun 15, 2026', isoDate: '2026-06-15', federalSharePct: 25, californiaSharePct: 40 },
    { id: '2026-Q3', quarter: 'Q3 2026', dueDateLabel: 'Sep 15, 2026', isoDate: '2026-09-15', federalSharePct: 25, californiaSharePct: 0 },
    { id: '2026-Q4', quarter: 'Q4 2026', dueDateLabel: 'Jan 15, 2027', isoDate: '2027-01-15', federalSharePct: 25, californiaSharePct: 30 },
  ],
};

const SAFE_HARBOR_PROFILES_2026 = {
  single: {
    ...FILING_PROFILES_2026[200_000],
    additionalMedicareThreshold: 200_000,
  },
  mfj: {
    ...FILING_PROFILES_2026[250_000],
    additionalMedicareThreshold: 250_000,
  },
  hoh: {
    status: 'hoh',
    additionalMedicareThreshold: 200_000,
    standardDeduction: 24_150,
    qbiThreshold: 201_750,
    qbiPhaseIn: 75_000,
    brackets: SALT_RULES_2026.profiles.hoh.brackets,
  },
  mfs: {
    ...FILING_PROFILES_2026[125_000],
    additionalMedicareThreshold: 125_000,
  },
};

const SAFE_HARBOR_METHOD_LABELS = {
  'prior-year-100': '100% Prior-Year Tax (IRC §6654)',
  'prior-year-110': '110% Prior-Year Tax (High-AGI Rule)',
  'current-year-90': '90% Current-Year Estimated Tax',
  'de-minimis-exempt': 'Exempt (< $1,000 Balance Due)',
};

export function computeSafeHarbor2026({
  netSelfEmploymentIncome = 0,
  otherW2Wages = 0,
  priorYearAGI = 0,
  priorYearTotalTax = 0,
  annualWithholding = 0,
  filingStatus = 'single',
  applyQbiDeduction = true,
  isSSTB = false,
} = {}) {
  const netSEIncome = sanitizeNonNegative(netSelfEmploymentIncome);
  const w2Wages = sanitizeNonNegative(otherW2Wages);
  const priorAGI = sanitizeNonNegative(priorYearAGI);
  const priorTax = sanitizeNonNegative(priorYearTotalTax);
  const withholding = sanitizeNonNegative(annualWithholding);

  const resolvedStatus = SAFE_HARBOR_PROFILES_2026[filingStatus] ? filingStatus : 'single';
  const profile = SAFE_HARBOR_PROFILES_2026[resolvedStatus];

  // Schedule SE: 92.35% net earnings factor & $184,500 OASDI wage base (reduced by W-2 wages)
  const netEarningsSE = netSEIncome * SAFE_HARBOR_RULES_2026.seNetEarningsFactor;
  let baseSelfEmploymentTax = 0;
  let additionalMedicareTax = 0;

  if (netEarningsSE < SAFE_HARBOR_RULES_2026.seMinimumEarnings) {
    baseSelfEmploymentTax = 0;
    additionalMedicareTax = Math.max(0, w2Wages - profile.additionalMedicareThreshold)
      * SAFE_HARBOR_RULES_2026.additionalMedicareRate;
  } else {
    const remainingSocialSecurityRoom = Math.max(0, SAFE_HARBOR_RULES_2026.socialSecurityLimit - w2Wages);
    const socialSecurityTax = Math.min(netEarningsSE, remainingSocialSecurityRoom)
      * SAFE_HARBOR_RULES_2026.socialSecurityRate;
    const medicareTax = netEarningsSE * SAFE_HARBOR_RULES_2026.medicareRate;
    baseSelfEmploymentTax = socialSecurityTax + medicareTax;

    const combinedMedicareEarnings = w2Wages + netEarningsSE;
    additionalMedicareTax = Math.max(0, combinedMedicareEarnings - profile.additionalMedicareThreshold)
      * SAFE_HARBOR_RULES_2026.additionalMedicareRate;
  }

  const totalSelfEmploymentTax = baseSelfEmploymentTax + additionalMedicareTax;
  const deductibleHalfSE = baseSelfEmploymentTax / 2;

  const estimatedAGI = Math.max(0, w2Wages + netSEIncome - deductibleHalfSE);
  const taxableBeforeQbi = Math.max(0, estimatedAGI - profile.standardDeduction);
  const qbiDeduction = applyQbiDeduction
    ? computeQbiDeduction({
        qbiIncome: Math.max(0, netSEIncome - deductibleHalfSE),
        taxableIncomeBeforeQbi: taxableBeforeQbi,
        w2Wages: 0,
        profile,
        isSSTB: Boolean(isSSTB),
      })
    : 0;

  const taxableIncome = Math.max(0, taxableBeforeQbi - qbiDeduction);
  const fedResult = computeFederalIncomeTax(taxableIncome, profile.brackets);
  const estimatedCurrentYearTotalTax = fedResult.tax + totalSelfEmploymentTax;

  // IRC §6654 Safe Harbor rules: 110% if prior AGI > $150k ($75k MFS), else 100%, or 90% of current year
  const highIncomePriorAgiThreshold = resolvedStatus === 'mfs'
    ? SAFE_HARBOR_RULES_2026.highAgiThresholdMFS
    : SAFE_HARBOR_RULES_2026.highAgiThreshold;
  const priorYearMultiplier = priorAGI > highIncomePriorAgiThreshold ? 1.10 : 1.00;
  const priorYearSafeHarborTarget = priorTax * priorYearMultiplier;
  const currentYearSafeHarborTarget = estimatedCurrentYearTotalTax * 0.90;

  const estimatedBalanceDue = Math.max(0, estimatedCurrentYearTotalTax - withholding);
  const deMinimisExempt = estimatedBalanceDue < SAFE_HARBOR_RULES_2026.deMinimisBalance;

  const requiredAnnualSafeHarbor = Math.min(priorYearSafeHarborTarget, currentYearSafeHarborTarget);
  let governingMethod;
  if (deMinimisExempt) {
    governingMethod = 'de-minimis-exempt';
  } else if (currentYearSafeHarborTarget < priorYearSafeHarborTarget) {
    governingMethod = 'current-year-90';
  } else {
    governingMethod = priorYearMultiplier > 1.0 ? 'prior-year-110' : 'prior-year-100';
  }

  const remainingAnnualSafeHarbor = deMinimisExempt
    ? 0
    : Math.max(0, requiredAnnualSafeHarbor - withholding);
  const quarterlyPayment = remainingAnnualSafeHarbor / 4;
  const estimatedRemainingBalanceAfterSafeHarbor = Math.max(
    0,
    estimatedCurrentYearTotalTax - withholding - remainingAnnualSafeHarbor,
  );

  const installments = SAFE_HARBOR_RULES_2026.official2026Schedule.map((item) => ({
    ...item,
    federalAmount: quarterlyPayment,
  }));

  return {
    filingStatus: resolvedStatus,
    netEarningsSE,
    baseSelfEmploymentTax,
    additionalMedicareTax,
    totalSelfEmploymentTax,
    deductibleHalfSE,
    estimatedAGI,
    qbiDeduction,
    taxableIncome,
    federalIncomeTax: fedResult.tax,
    marginalRate: fedResult.marginalRate,
    estimatedCurrentYearTotalTax,
    highIncomePriorAgiThreshold,
    priorYearMultiplier,
    priorYearSafeHarborTarget,
    currentYearSafeHarborTarget,
    requiredAnnualSafeHarbor,
    governingMethod,
    governingMethodLabel: SAFE_HARBOR_METHOD_LABELS[governingMethod],
    deMinimisExempt,
    remainingAnnualSafeHarbor,
    quarterlyPayment,
    estimatedRemainingBalanceAfterSafeHarbor,
    installments,
  };
}

// 2026 Split-Year IRS Standard Business Mileage Deduction (Notice 2026-10: 72.5c H1; Announcement 2026-11: 76.0c H2).
export function calculateMileageDeduction2026({
  h1Miles = 0,
  h2Miles = 0,
  marginalRate = 0.24,
  entityType = 'schedule-c',
  aboveSocialSecurityCap = false,
} = {}) {
  const safeH1 = sanitizeNonNegative(h1Miles);
  const safeH2 = sanitizeNonNegative(h2Miles);
  const safeMarginal = Math.min(0.37, sanitizeNonNegative(marginalRate));

  const h1Deduction = safeH1 * MILEAGE_RATES_2026.h1Rate;
  const h2Deduction = safeH2 * MILEAGE_RATES_2026.h2Rate;
  const totalMiles = safeH1 + safeH2;
  const totalDeduction = h1Deduction + h2Deduction;
  const rawBlendedRate = totalMiles > 0 ? totalDeduction / totalMiles : MILEAGE_RATES_2026.h2Rate;
  const blendedRate = Number.isFinite(rawBlendedRate) ? rawBlendedRate : MILEAGE_RATES_2026.h2Rate;

  // Schedule C deduction lowers SE tax (14.13% below OASDI cap, 2.68% above) and income tax (net of 20% QBI & 1/2 SE deduction).
  // S-Corp Accountable Plan reimbursement (IRC §62(c)) deducts at corporate level (reduces K-1 profit) without payroll tax on reimbursement.
  const isScheduleC = entityType === 'schedule-c';
  const effectiveSeTaxRate = isScheduleC
    ? (aboveSocialSecurityCap ? 0.9235 * 0.029 : 0.9235 * 0.153)
    : 0;
  const seTaxSavings = totalDeduction * effectiveSeTaxRate;
  const federalIncomeTaxSavings = totalDeduction * safeMarginal;
  const estimatedFederalSavings = seTaxSavings + federalIncomeTaxSavings;

  return {
    h1Miles: safeH1,
    h2Miles: safeH2,
    totalMiles,
    h1Rate: MILEAGE_RATES_2026.h1Rate,
    h2Rate: MILEAGE_RATES_2026.h2Rate,
    blendedRate,
    h1Deduction,
    h2Deduction,
    totalDeduction,
    entityType: isScheduleC ? 'schedule-c' : 'scorp-accountable',
    seTaxSavings,
    federalIncomeTaxSavings,
    estimatedFederalSavings,
  };
}

// --- 2026 Q4 1099 Estimated Tax & Jan 15, 2027 Underpayment Penalty Engine ---
// Primary IRS sources:
//   - IRC §6654 & Form 2210 Penalty Worksheet (simple daily interest: underpayment * rate * days / 365)
//   - Q2 2026 (Apr 1–Jun 30, 2026): 6% individual underpayment (Rev. Rul. 2026-5)
//   - Q3 2026 (Jul 1–Sep 30, 2026): 7% individual underpayment (Rev. Rul. 2026-10, IRB 2026-22)
//   - Q4 2026 (Oct 1–Dec 31, 2026): 7% individual underpayment (IR-2026-98 / Rev. Rul. 2026-15)
//   - Q1 2027 (Jan 1–Mar 31, 2027): 8% individual underpayment (IR-2026-144 / Rev. Rul. 2026-25, Nov 24, 2026)
export const IRS_UNDERPAYMENT_RATES_2026_2027 = {
  q1_2026: 0.07,
  q2_2026: 0.06,
  q3_2026: 0.07,
  q4_2026: 0.07,
  q1_2027: 0.08,
  daysInYear: 365,
  q4DueDate: '2027-01-15',
  earlyFilingWaiverDate: '2027-02-01', // IRC §6654(h) & §7503 (Jan 31, 2027 is a Sunday)
  filingDueDate: '2027-04-15',
  ratePeriods: [
    { id: 'q2-apr15-jun15', label: 'Apr 15 – Jun 15, 2026 (Q2 2026)', days: 61, rate: 0.06, source: 'Rev. Rul. 2026-5' },
    { id: 'q2-jun15-jun30', label: 'Jun 15 – Jun 30, 2026 (Q2 2026)', days: 15, rate: 0.06, source: 'Rev. Rul. 2026-5' },
    { id: 'q3-jul01-sep15', label: 'Jul 1 – Sep 15, 2026 (Q3 2026)', days: 77, rate: 0.07, source: 'Rev. Rul. 2026-10 (IRB 2026-22)' },
    { id: 'q3-sep15-sep30', label: 'Sep 15 – Sep 30, 2026 (Q3 2026)', days: 15, rate: 0.07, source: 'Rev. Rul. 2026-10 (IRB 2026-22)' },
    { id: 'q4-oct01-dec31', label: 'Oct 1 – Dec 31, 2026 (Q4 2026)', days: 92, rate: 0.07, source: 'IR-2026-98 / Rev. Rul. 2026-15' },
    { id: 'q1-2027-jan01-jan15', label: 'Jan 1 – Jan 15, 2027 (Q1 2027)', days: 15, rate: 0.08, source: 'IR-2026-144' },
    { id: 'q1-2027-jan15-apr15', label: 'Jan 15 – Apr 15, 2027 (75d Q1 8% + 15d Q2 benchmark)', days: 90, rate: 0.08, source: 'IR-2026-144 (75d Q1 8% + 15d Q2 benchmark; Q2 2027 rate pending)' },
  ],
};

export function calculateJan15Penalty2026({
  netSelfEmploymentIncome = 0,
  otherW2Wages = 0,
  priorYearAGI = 0,
  priorYearTotalTax = 0,
  annualWithholding = 0,
  q1Paid = 0,
  q2Paid = 0,
  q3Paid = 0,
  q4PlannedPayment = null,
  filingStatus = 'single',
  applyQbiDeduction = true,
  isSSTB = false,
} = {}) {
  const safeHarbor = computeSafeHarbor2026({
    netSelfEmploymentIncome,
    otherW2Wages,
    priorYearAGI,
    priorYearTotalTax,
    annualWithholding,
    filingStatus,
    applyQbiDeduction,
    isSSTB,
  });

  const q1 = sanitizeNonNegative(q1Paid);
  const q2 = sanitizeNonNegative(q2Paid);
  const q3 = sanitizeNonNegative(q3Paid);
  const totalEstimatedPaidQ1ToQ3 = q1 + q2 + q3;
  const withholding = sanitizeNonNegative(annualWithholding);

  const requiredAnnual = safeHarbor.deMinimisExempt ? 0 : safeHarbor.requiredAnnualSafeHarbor;
  const requiredPerQuarter = requiredAnnual / 4;
  const withholdingPerQuarter = withholding / 4;

  // Running Form 2210 net credit/shortfall balance at each quarterly due date (Q1 Apr 15, Q2 Jun 15, Q3 Sep 15).
  const balAfterQ1 = (withholdingPerQuarter + q1) - requiredPerQuarter;
  const underpaymentQ1 = Math.max(0, -balAfterQ1);

  const balAfterQ2 = balAfterQ1 + (withholdingPerQuarter + q2) - requiredPerQuarter;
  const underpaymentQ2 = Math.max(0, -balAfterQ2);

  const balAfterQ3 = balAfterQ2 + (withholdingPerQuarter + q3) - requiredPerQuarter;
  const underpaymentQ3 = Math.max(0, -balAfterQ3);

  const remainingDueByJan15 = safeHarbor.deMinimisExempt
    ? 0
    : Math.max(0, requiredAnnual - withholding - totalEstimatedPaidQ1ToQ3);

  const hasCustomQ4 = q4PlannedPayment !== null && q4PlannedPayment !== undefined && q4PlannedPayment !== '';
  const plannedQ4Payment = hasCustomQ4 ? sanitizeNonNegative(q4PlannedPayment) : remainingDueByJan15;
  const q4ShortfallAfterPlanned = Math.max(0, remainingDueByJan15 - plannedQ4Payment);

  const { daysInYear, q2_2026, q3_2026, q4_2026, q1_2027 } = IRS_UNDERPAYMENT_RATES_2026_2027;

  // Exact Form 2210 daily simple interest across 2026–2027 rate windows
  const penApr15Jun15 = underpaymentQ1 * q2_2026 * (61 / daysInYear);
  const penJun15Jun30 = underpaymentQ2 * q2_2026 * (15 / daysInYear);
  const penJul01Sep15 = underpaymentQ2 * q3_2026 * (77 / daysInYear);
  const penSep15Sep30 = underpaymentQ3 * q3_2026 * (15 / daysInYear);
  const penOct01Dec31 = underpaymentQ3 * q4_2026 * (92 / daysInYear);

  const accruedPenaltyThroughDec31 =
    penApr15Jun15 + penJun15Jun30 + penJul01Sep15 + penSep15Sep30 + penOct01Dec31;

  // Jan 1 – Jan 15, 2027 (15 days @ 8% per IR-2026-144) applies only to unpaid Q1–Q3 arrears
  const penJan01Jan15OnArrears = underpaymentQ3 * q1_2027 * (15 / daysInYear);

  // Jan 15 – Apr 15, 2027 (90 days @ 8% Q1 2027 statutory rate) applies to any balance still unpaid after Jan 15
  const penJan15Apr15IfSkipped = remainingDueByJan15 * q1_2027 * (90 / daysInYear);
  const penJan15Apr15WithPlanned = q4ShortfallAfterPlanned * q1_2027 * (90 / daysInYear);

  const penaltyIfPayFullByDec31 = accruedPenaltyThroughDec31;
  const penaltyIfPayFullByJan15 = accruedPenaltyThroughDec31 + penJan01Jan15OnArrears;
  const penaltyWithPlannedPayment = penaltyIfPayFullByJan15 + penJan15Apr15WithPlanned;
  const penaltyIfSkipJan15UntilApr15 = penaltyIfPayFullByJan15 + penJan15Apr15IfSkipped;

  const penaltySavedByPayingByJan15 = penJan15Apr15IfSkipped;
  const extraSavingsPayingByDec31 = penJan01Jan15OnArrears;

  // Direct 7% (2026 Q4) vs 8% (2027 Q1, IR-2026-144) daily & 30-day monthly burn on exposed shortfall
  const rateBasisBalance = q4ShortfallAfterPlanned > 0 ? q4ShortfallAfterPlanned : remainingDueByJan15;
  const dailyPenaltyAt7Pct = (rateBasisBalance * q4_2026) / daysInYear;
  const monthlyPenaltyAt7Pct = dailyPenaltyAt7Pct * 30;
  const dailyPenaltyAt8Pct = (rateBasisBalance * q1_2027) / daysInYear;
  const monthlyPenaltyAt8Pct = dailyPenaltyAt8Pct * 30;
  const dailyPenaltyDelta7To8 = dailyPenaltyAt8Pct - dailyPenaltyAt7Pct;
  const monthlyPenaltyDelta7To8 = monthlyPenaltyAt8Pct - monthlyPenaltyAt7Pct;

  const estimatedApr15TrueUpAfterPlanned = Math.max(
    0,
    safeHarbor.estimatedCurrentYearTotalTax - withholding - totalEstimatedPaidQ1ToQ3 - plannedQ4Payment,
  );

  return {
    safeHarbor,
    filingStatus: safeHarbor.filingStatus,
    q1Paid: q1,
    q2Paid: q2,
    q3Paid: q3,
    totalEstimatedPaidQ1ToQ3,
    annualWithholding: withholding,
    requiredAnnualSafeHarbor: requiredAnnual,
    requiredPerQuarter,
    underpaymentQ1,
    underpaymentQ2,
    underpaymentQ3,
    remainingDueByJan15,
    plannedQ4Payment,
    q4ShortfallAfterPlanned,
    estimatedApr15TrueUpAfterPlanned,
    accruedPenaltyThroughDec31,
    penJan01Jan15OnArrears,
    penJan15Apr15WithPlanned,
    penJan15Apr15IfSkipped,
    penaltyIfPayFullByDec31,
    penaltyIfPayFullByJan15,
    penaltyWithPlannedPayment,
    penaltyIfSkipJan15UntilApr15,
    penaltySavedByPayingByJan15,
    extraSavingsPayingByDec31,
    rateBasisBalance,
    dailyPenaltyAt7Pct,
    monthlyPenaltyAt7Pct,
    dailyPenaltyAt8Pct,
    monthlyPenaltyAt8Pct,
    dailyPenaltyDelta7To8,
    monthlyPenaltyDelta7To8,
    rate2026Q2: q2_2026,
    rate2026Q4: q4_2026,
    rate2027Q1: q1_2027,
    quarterBreakdown: [
      { quarter: 'Q1 2026', dueDate: 'Apr 15, 2026', required: requiredPerQuarter, credited: withholdingPerQuarter + q1, cumulativeShortfall: underpaymentQ1 },
      { quarter: 'Q2 2026', dueDate: 'Jun 15, 2026', required: requiredPerQuarter, credited: withholdingPerQuarter + q2, cumulativeShortfall: underpaymentQ2 },
      { quarter: 'Q3 2026', dueDate: 'Sep 15, 2026', required: requiredPerQuarter, credited: withholdingPerQuarter + q3, cumulativeShortfall: underpaymentQ3 },
      { quarter: 'Q4 2026', dueDate: 'Jan 15, 2027', required: requiredPerQuarter, credited: withholdingPerQuarter + plannedQ4Payment, cumulativeShortfall: q4ShortfallAfterPlanned },
    ],
  };
}

// --- 5 Legal 2026 Year-End Tax Moves Before Dec 31, 2026 ---
// Primary IRS sources:
//   - Solo 401(k): IRS Notice 2025-67 (IRC §402(g) $24,500; §415(c) $72,000; §414(v) $8,000 / $11,250; §401(a)(17) $360,000)
//   - HSA: IRS Rev. Proc. 2025-19 (IRC §223: $4,400 self-only; $8,750 family; +$1,000 age 55+ catch-up)
//   - Section 179: IRS Rev. Proc. 2025-32 & Pub. L. 119-21 (OBBBA): $2,560,000 max; $4,090,000 phase-out start
//   - SALT Cap: Pub. L. 119-21 §70120 (IRC §164(b)(6)-(7): $40,400 cap; $505,000 MAGI phase-down @ 30% to $10,000 floor)
//   - QBI §199A: Permanent 20% post-OBBBA & IRS Rev. Proc. 2025-32 ($201,750 Single/HOH; $403,500 MFJ; $201,775 MFS)
export const YEAR_END_LIMITS_2026 = {
  solo401k: {
    electiveDeferral402g: ROTH_LIMITS_2026.limit402g, // $24,500
    overall415c: ROTH_LIMITS_2026.limit415c, // $72,000
    catchUp50: ROTH_LIMITS_2026.catchUp50, // $8,000
    catchUp60To63: ROTH_LIMITS_2026.catchUp60To63, // $11,250
    compLimit401a17: ROTH_LIMITS_2026.compLimit401a17, // $360,000
    employerRateScheduleC: 0.20, // IRS Pub. 560 effective rate on (net SE profit - 1/2 SE tax)
    employerRateScorp: 0.25, // 25% of W-2 compensation
  },
  hsa: {
    self: 4_400,
    family: 8_750,
    catchUp55: 1_000,
    source: 'IRS Rev. Proc. 2025-19',
  },
  section179: {
    maxDeduction: 2_560_000,
    phaseoutStart: 4_090_000,
    phaseoutEnd: 6_650_000,
    source: 'IRS Rev. Proc. 2025-32 / Pub. L. 119-21',
  },
  salt: SALT_RULES_2026,
  deadline: '2026-12-31',
};

function computeSeTaxForSnapshot({ entityType, businessProfit, w2Wages, additionalMedicareThreshold }) {
  if (entityType === 'scorp') {
    const additionalMedicare = Math.max(0, w2Wages - additionalMedicareThreshold)
      * SAFE_HARBOR_RULES_2026.additionalMedicareRate;
    return { baseSeTax: 0, additionalMedicare, totalSeTax: additionalMedicare, deductibleHalfSe: 0 };
  }
  const netEarningsSE = businessProfit * SAFE_HARBOR_RULES_2026.seNetEarningsFactor;
  if (netEarningsSE < SAFE_HARBOR_RULES_2026.seMinimumEarnings) {
    const additionalMedicare = Math.max(0, w2Wages - additionalMedicareThreshold)
      * SAFE_HARBOR_RULES_2026.additionalMedicareRate;
    return { baseSeTax: 0, additionalMedicare, totalSeTax: additionalMedicare, deductibleHalfSe: 0 };
  }
  const ssRoom = Math.max(0, SOCIAL_SECURITY_LIMIT - w2Wages);
  const ssTax = Math.min(netEarningsSE, ssRoom) * SAFE_HARBOR_RULES_2026.socialSecurityRate;
  const medTax = netEarningsSE * SAFE_HARBOR_RULES_2026.medicareRate;
  const baseSeTax = ssTax + medTax;
  const additionalMedicare = Math.max(0, w2Wages + netEarningsSE - additionalMedicareThreshold)
    * SAFE_HARBOR_RULES_2026.additionalMedicareRate;
  return {
    baseSeTax,
    additionalMedicare,
    totalSeTax: baseSeTax + additionalMedicare,
    deductibleHalfSe: baseSeTax / 2,
  };
}

function evaluateYearEndSnapshot({
  filingStatus,
  entityType,
  businessProfit,
  w2Wages,
  isSSTB,
  solo401kEmployee,
  solo401kEmployer,
  hsaDeduction,
  saltPaid,
  otherItemized,
}) {
  const profile = SAFE_HARBOR_PROFILES_2026[filingStatus] ?? SAFE_HARBOR_PROFILES_2026.single;
  const se = computeSeTaxForSnapshot({
    entityType,
    businessProfit,
    w2Wages,
    additionalMedicareThreshold: profile.additionalMedicareThreshold,
  });

  const solo401kTotal = solo401kEmployee + solo401kEmployer;
  const magi = Math.max(0, w2Wages + businessProfit - se.deductibleHalfSe - solo401kTotal - hsaDeduction);
  const salt = calculateSaltCliff({
    magi,
    saltPaid,
    otherItemized,
    status: filingStatus,
  });

  const taxableBeforeQbi = Math.max(0, magi - salt.deductionUsed);
  // IRC §199A & Form 8995: Schedule C QBI is reduced by 1/2 SE tax and self-employed retirement plan deductions;
  // S-Corp QBI is K-1 profit after employer profit-sharing contribution (W-2 salary excluded per §199A(c)(4)(A)).
  const qbiBase = entityType === 'scorp'
    ? Math.max(0, businessProfit - solo401kEmployer)
    : Math.max(0, businessProfit - se.deductibleHalfSe - solo401kTotal);
  const qbiW2 = entityType === 'scorp' ? w2Wages : 0;

  const qbiDeduction = computeQbiDeduction({
    qbiIncome: qbiBase,
    taxableIncomeBeforeQbi: taxableBeforeQbi,
    w2Wages: qbiW2,
    profile,
    isSSTB,
  });

  const taxableIncome = Math.max(0, taxableBeforeQbi - qbiDeduction);
  const fed = computeFederalIncomeTax(taxableIncome, profile.brackets);

  let qbiZone = 'full';
  if (taxableBeforeQbi >= profile.qbiThreshold + profile.qbiPhaseIn) {
    qbiZone = isSSTB ? 'phased-out' : 'w2-limited';
  } else if (taxableBeforeQbi > profile.qbiThreshold) {
    qbiZone = 'phase-in';
  }

  return {
    businessProfit,
    seTax: se.totalSeTax,
    deductibleHalfSe: se.deductibleHalfSe,
    magi,
    salt,
    deductionUsed: salt.deductionUsed,
    taxableBeforeQbi,
    qbiBase,
    qbiDeduction,
    qbiZone,
    qbiThreshold: profile.qbiThreshold,
    qbiPhaseOutEnd: profile.qbiThreshold + profile.qbiPhaseIn,
    taxableIncome,
    federalIncomeTax: fed.tax,
    marginalRate: fed.marginalRate,
    totalFederalTax: fed.tax + se.totalSeTax,
  };
}

export function calculateYearEndMoves2026({
  filingStatus = 'single',
  entityType = 'schedule-c',
  age = 42,
  netBusinessProfit = 240_000,
  w2Wages = 0,
  isSSTB = false,
  solo401kEmployee = 24_500,
  solo401kEmployer = 20_000,
  hsaCoverage = 'self',
  hsaContribution = 4_400,
  section179Purchase = 15_000,
  currentSaltPaid = 22_000,
  additionalSaltPrepay = 0,
  otherItemized = 12_000,
} = {}) {
  const resolvedStatus = SAFE_HARBOR_PROFILES_2026[filingStatus] ? filingStatus : 'single';
  const resolvedEntity = entityType === 'scorp' ? 'scorp' : 'schedule-c';
  const safeAge = Math.max(18, Math.min(100, Math.floor(Number(age) || 0)));
  const profit = sanitizeNonNegative(netBusinessProfit);
  const w2 = sanitizeNonNegative(w2Wages);
  const reqEmpDeferral = sanitizeNonNegative(solo401kEmployee);
  const reqEmprContrib = sanitizeNonNegative(solo401kEmployer);
  const reqHsa = sanitizeNonNegative(hsaContribution);
  const req179 = sanitizeNonNegative(section179Purchase);
  const baseSalt = sanitizeNonNegative(currentSaltPaid);
  const extraSalt = sanitizeNonNegative(additionalSaltPrepay);
  const otherDed = sanitizeNonNegative(otherItemized);
  const sstbFlag = Boolean(isSSTB);

  const profile = SAFE_HARBOR_PROFILES_2026[resolvedStatus];

  // 1. Section 179 statutory cap (Rev. Proc. 2025-32: $2,560,000 max, $4,090,000 phase-out, business income cap §179(b)(3))
  const sec179PhaseoutReduction = Math.max(0, req179 - YEAR_END_LIMITS_2026.section179.phaseoutStart);
  const sec179StatutoryCap = Math.max(0, YEAR_END_LIMITS_2026.section179.maxDeduction - sec179PhaseoutReduction);
  const activeBusinessIncomeCap = resolvedEntity === 'scorp' ? profit + w2 : profit;
  const maxSection179Allowed = Math.min(sec179StatutoryCap, activeBusinessIncomeCap);
  const validSection179 = Math.min(req179, maxSection179Allowed);
  const section179Carryforward = Math.max(0, Math.min(req179, sec179StatutoryCap) - validSection179);
  const profitAfter179 = Math.max(0, profit - validSection179);

  // 2. Solo 401(k) 2026 statutory caps (Notice 2025-67: $24,500 §402(g), $72,000 §415(c), $8K/$11.25K catch-up)
  let catchUpMax = 0;
  let catchUpTier = 'none';
  if (safeAge >= 60 && safeAge <= 63) {
    catchUpMax = YEAR_END_LIMITS_2026.solo401k.catchUp60To63;
    catchUpTier = 'super-60-63';
  } else if (safeAge >= 50) {
    catchUpMax = YEAR_END_LIMITS_2026.solo401k.catchUp50;
    catchUpTier = 'standard-50';
  }

  const post179Se = computeSeTaxForSnapshot({
    entityType: resolvedEntity,
    businessProfit: profitAfter179,
    w2Wages: w2,
    additionalMedicareThreshold: profile.additionalMedicareThreshold,
  });
  const planCompensation = resolvedEntity === 'scorp'
    ? w2
    : Math.max(0, profitAfter179 - post179Se.deductibleHalfSe);
  const cappedPlanComp = Math.min(planCompensation, YEAR_END_LIMITS_2026.solo401k.compLimit401a17);

  const maxSoloEmployee = Math.min(planCompensation, YEAR_END_LIMITS_2026.solo401k.electiveDeferral402g + catchUpMax);
  const validSoloEmployee = Math.min(reqEmpDeferral, maxSoloEmployee);
  const baseEmployeeUsedFor415c = Math.min(validSoloEmployee, YEAR_END_LIMITS_2026.solo401k.electiveDeferral402g);

  const employerRate = resolvedEntity === 'scorp'
    ? YEAR_END_LIMITS_2026.solo401k.employerRateScorp
    : YEAR_END_LIMITS_2026.solo401k.employerRateScheduleC;
  const maxEmployerByComp = cappedPlanComp * employerRate;
  const remaining415cRoom = Math.max(0, Math.min(planCompensation, YEAR_END_LIMITS_2026.solo401k.overall415c) - baseEmployeeUsedFor415c);
  const remainingCompRoom = Math.max(0, planCompensation - validSoloEmployee);
  const maxSoloEmployer = Math.max(0, Math.min(maxEmployerByComp, remaining415cRoom, remainingCompRoom));
  const maxBaseEmployeeFor415c = Math.min(maxSoloEmployee, YEAR_END_LIMITS_2026.solo401k.electiveDeferral402g);
  const remaining415cAtMaxEmployee = Math.max(
    0,
    Math.min(planCompensation, YEAR_END_LIMITS_2026.solo401k.overall415c) - maxBaseEmployeeFor415c,
  );
  const maxSoloEmployerAtMaxEmployee = Math.max(
    0,
    Math.min(maxEmployerByComp, remaining415cAtMaxEmployee, Math.max(0, planCompensation - maxSoloEmployee)),
  );
  const validSoloEmployer = Math.min(reqEmprContrib, maxSoloEmployer);
  const validSoloTotal = validSoloEmployee + validSoloEmployer;
  const maxSoloTotal = Math.min(
    planCompensation,
    Math.min(YEAR_END_LIMITS_2026.solo401k.overall415c, maxBaseEmployeeFor415c + maxEmployerByComp) + catchUpMax,
  );

  // 3. HSA 2026 statutory cap (Rev. Proc. 2025-19: $4,400 self, $8,750 family, +$1,000 age 55+)
  const hsaCatchUp = safeAge >= 55 && hsaCoverage !== 'none' ? YEAR_END_LIMITS_2026.hsa.catchUp55 : 0;
  const hsaBaseMax = hsaCoverage === 'family'
    ? YEAR_END_LIMITS_2026.hsa.family
    : hsaCoverage === 'self'
      ? YEAR_END_LIMITS_2026.hsa.self
      : 0;
  const maxHsaAllowed = hsaBaseMax + hsaCatchUp;
  const validHsa = Math.min(reqHsa, maxHsaAllowed);

  // 4. Exact sequential waterfall (zero double-counting; line items sum exactly to totalFederalTaxSaved)
  const baseParams = {
    filingStatus: resolvedStatus,
    entityType: resolvedEntity,
    businessProfit: profit,
    w2Wages: w2,
    isSSTB: sstbFlag,
    solo401kEmployee: 0,
    solo401kEmployer: 0,
    hsaDeduction: 0,
    saltPaid: baseSalt,
    otherItemized: otherDed,
  };

  const snap0 = evaluateYearEndSnapshot(baseParams);
  const snap1 = evaluateYearEndSnapshot({
    ...baseParams,
    solo401kEmployee: validSoloEmployee,
    solo401kEmployer: validSoloEmployer,
  });
  const snap2 = evaluateYearEndSnapshot({
    ...baseParams,
    solo401kEmployee: validSoloEmployee,
    solo401kEmployer: validSoloEmployer,
    hsaDeduction: validHsa,
  });
  const snap3 = evaluateYearEndSnapshot({
    ...baseParams,
    businessProfit: profitAfter179,
    solo401kEmployee: validSoloEmployee,
    solo401kEmployer: validSoloEmployer,
    hsaDeduction: validHsa,
  });
  const snap4 = evaluateYearEndSnapshot({
    ...baseParams,
    businessProfit: profitAfter179,
    solo401kEmployee: validSoloEmployee,
    solo401kEmployer: validSoloEmployer,
    hsaDeduction: validHsa,
    saltPaid: baseSalt + extraSalt,
  });

  const solo401kTaxSaved = snap0.totalFederalTax - snap1.totalFederalTax;
  const hsaTaxSaved = snap1.totalFederalTax - snap2.totalFederalTax;
  const section179TaxSaved = snap2.totalFederalTax - snap3.totalFederalTax;
  const section179SeTaxSaved = snap2.seTax - snap3.seTax;
  const section179IncomeTaxSaved = snap2.federalIncomeTax - snap3.federalIncomeTax;
  const saltPrepayTaxSaved = snap3.totalFederalTax - snap4.totalFederalTax;
  const totalFederalTaxSaved = snap0.totalFederalTax - snap4.totalFederalTax;

  // SALT cliff recapture & remaining cap room
  const saltCapRestoredByMagiMoves = Math.max(0, snap3.salt.effectiveSaltCap - snap0.salt.effectiveSaltCap);
  const saltRoomBeforePrepay = Math.max(0, snap3.salt.effectiveSaltCap - baseSalt);
  const effectiveExtraSaltDeducted = Math.max(0, snap4.salt.deductibleSalt - snap3.salt.deductibleSalt);

  // QBI §199A threshold diagnostics
  const qbiThreshold = profile.qbiThreshold;
  const qbiPhaseOutEnd = profile.qbiThreshold + profile.qbiPhaseIn;
  const overQbiThresholdBefore = Math.max(0, snap0.taxableBeforeQbi - qbiThreshold);
  const overQbiThresholdAfter = Math.max(0, snap4.taxableBeforeQbi - qbiThreshold);
  const qbiDeductionDelta = snap4.qbiDeduction - snap0.qbiDeduction;
  const crossedBelowQbiThreshold = snap0.taxableBeforeQbi > qbiThreshold && snap4.taxableBeforeQbi <= qbiThreshold;

  const totalCashOutlay = validSoloTotal + validHsa + validSection179 + extraSalt;
  const totalDeductionValue = validSoloTotal + validHsa + validSection179 + effectiveExtraSaltDeducted;
  const rawBlendedSavingsRate = totalCashOutlay > 0 ? totalFederalTaxSaved / totalCashOutlay : 0;
  const blendedSavingsRate = Number.isFinite(rawBlendedSavingsRate) ? rawBlendedSavingsRate : 0;

  return {
    filingStatus: resolvedStatus,
    entityType: resolvedEntity,
    age: safeAge,
    isSSTB: sstbFlag,
    baseline: snap0,
    afterMoves: snap4,
    totalFederalTaxSaved,
    totalCashOutlay,
    totalDeductionValue,
    blendedSavingsRate,
    caps: {
      catchUpMax,
      catchUpTier,
      planCompensation,
      maxSoloEmployee,
      maxSoloEmployer,
      maxSoloEmployerAtMaxEmployee,
      maxSoloTotal,
      maxHsaAllowed,
      hsaCatchUp,
      maxSection179Allowed,
      sec179StatutoryCap,
      section179Carryforward,
      qbiThreshold,
      qbiPhaseOutEnd,
    },
    moves: {
      solo401k: {
        employee: validSoloEmployee,
        employer: validSoloEmployer,
        total: validSoloTotal,
        taxSaved: solo401kTaxSaved,
        effectiveRate: validSoloTotal > 0 ? solo401kTaxSaved / validSoloTotal : 0,
      },
      hsa: {
        coverage: hsaCoverage,
        contribution: validHsa,
        maxAllowed: maxHsaAllowed,
        taxSaved: hsaTaxSaved,
        effectiveRate: validHsa > 0 ? hsaTaxSaved / validHsa : 0,
      },
      section179: {
        requested: req179,
        deducted: validSection179,
        carryforward: section179Carryforward,
        seTaxSaved: section179SeTaxSaved,
        incomeTaxSaved: section179IncomeTaxSaved,
        taxSaved: section179TaxSaved,
        effectiveRate: validSection179 > 0 ? section179TaxSaved / validSection179 : 0,
      },
      salt: {
        baseSaltPaid: baseSalt,
        additionalSaltPrepay: extraSalt,
        effectiveCapBefore: snap0.salt.effectiveSaltCap,
        effectiveCapAfter: snap4.salt.effectiveSaltCap,
        capRestoredByMagiMoves: saltCapRestoredByMagiMoves,
        roomBeforePrepay: saltRoomBeforePrepay,
        extraSaltDeducted: effectiveExtraSaltDeducted,
        itemizingBefore: snap0.salt.recommendsItemizing,
        itemizingAfter: snap4.salt.recommendsItemizing,
        cliffActiveBefore: snap0.salt.cliffActive,
        cliffActiveAfter: snap4.salt.cliffActive,
        taxSaved: saltPrepayTaxSaved,
      },
      qbi: {
        threshold: qbiThreshold,
        phaseOutEnd: qbiPhaseOutEnd,
        zoneBefore: snap0.qbiZone,
        zoneAfter: snap4.qbiZone,
        qbiBefore: snap0.qbiDeduction,
        qbiAfter: snap4.qbiDeduction,
        qbiDelta: qbiDeductionDelta,
        overThresholdBefore: overQbiThresholdBefore,
        overThresholdAfter: overQbiThresholdAfter,
        crossedBelowThreshold: crossedBelowQbiThreshold,
      },
    },
  };
}

// --- 2026 BOFU Calculators: S-Corp Reasonable Salary (51 States + NYC) & OBBBA SALT + QBI §199A ---
const SCORP_UNMODELED_ENTITY_TAX_NOTES = {
  DC: 'DC imposes an 8.25% franchise tax and does not recognize federal S-Corp pass-through status.',
  TN: 'Tennessee imposes Franchise & Excise taxes (6.5% excise + franchise tax, $100 min).',
  NH: 'New Hampshire imposes Business Profits Tax (7.5%) and Business Enterprise Tax (0.55%) above filing thresholds.',
  MA: 'Massachusetts imposes a $456 minimum corporate excise plus an S-Corp net income tax above $6M/$9M receipts.',
  DE: 'Delaware imposes an annual corporate franchise tax based on shares or assumed par value capital.',
  NY: 'New York State imposes a fixed-dollar minimum S-Corp tax ($25–$4,500 based on NY receipts; NYC 8.85% GCT is modeled separately under NYC).',
  NJ: 'New Jersey imposes a Corporate Business Tax minimum fee ($500–$2,000+ depending on NJ receipts).',
  MN: 'Minnesota imposes an S-Corp minimum fee based on MN property, payroll, and sales.',
  OR: 'Oregon imposes a $150 minimum S-Corp excise tax plus Corporate Activity Tax above $1M OR commercial activity.',
  RI: 'Rhode Island imposes a $400 annual minimum corporate tax on S-Corporations.',
  KY: 'Kentucky imposes a Limited Liability Entity Tax (LLET, $175 minimum).',
  VT: 'Vermont imposes a $250 annual minimum business entity tax.',
  NC: 'North Carolina imposes an annual franchise tax ($200 minimum).',
  OH: 'Ohio imposes a Commercial Activity Tax (CAT) on OH gross receipts above $6M.',
  NV: 'Nevada imposes a Commerce Tax on NV gross revenue above $4M plus state business license fees.',
};

export function getScorpEntityTaxDisclosure2026(jurisdiction = 'TX', profit = 0) {
  const code = String(jurisdiction ?? 'TX').trim().toUpperCase() || 'TX';
  const safeProfit = sanitizeNonNegative(profit);

  if (code === 'CA') {
    return {
      jurisdiction: 'CA',
      modeled: true,
      category: 'modeled',
      warningLevel: 'none',
      highRevenueWarning: false,
      shortLabel: 'CA 1.5% / $800 min franchise tax (modeled)',
      detail: 'Modeled explicitly: greater of $800 minimum franchise tax or 1.5% of California S-Corp net income (Cal. Rev. & Tax. Code §23802).',
    };
  }
  if (code === 'IL') {
    return {
      jurisdiction: 'IL',
      modeled: true,
      category: 'modeled',
      warningLevel: 'none',
      highRevenueWarning: false,
      shortLabel: 'IL 1.5% PPRT replacement tax (modeled)',
      detail: 'Modeled explicitly: 1.5% Illinois Personal Property Replacement Tax on Form IL-1120-ST net income.',
    };
  }
  if (code === 'NYC') {
    return {
      jurisdiction: 'NYC',
      modeled: true,
      category: 'modeled',
      warningLevel: 'none',
      highRevenueWarning: false,
      shortLabel: 'NYC 8.85% GCT S-Corp surtax (modeled)',
      detail: 'Modeled explicitly: 8.85% NYC General Corporation Tax (NYC does not recognize federal S-Corp pass-through status; Admin. Code §11-604). Note: Sole proprietors above ~$100K may separately owe 4% NYC UBT (partially offset by NYC resident credit), not netted here.',
    };
  }
  if (code === 'TX') {
    const highRevenueWarning = safeProfit >= 2_000_000;
    const aboveThreshold = safeProfit >= TX_FRANCHISE_NO_TAX_DUE_2026;
    return {
      jurisdiction: 'TX',
      modeled: false,
      category: 'tx-franchise',
      warningLevel: highRevenueWarning ? 'warning' : 'info',
      highRevenueWarning,
      noTaxDueThreshold: TX_FRANCHISE_NO_TAX_DUE_2026,
      shortLabel: highRevenueWarning
        ? 'Not modeled — TX Franchise Tax report required above $2.65M ($0 due if tax < $1,000)'
        : '$0 if receipts <= $2.65M or computed TX Franchise Tax < $1,000 (not modeled)',
      detail: aboveThreshold
        ? 'Warning: Net profit is at or above the 2026 Texas Franchise Tax no-tax-due threshold ($2,650,000 annualized total revenue; Texas Comptroller). Texas Franchise Tax is NOT modeled here because it depends on gross receipts, Texas apportionment, and COGS/compensation/E-Z elections. Above $2,650,000, a franchise tax report (Form 05-158 or EZ Form 05-169) is required, though $0 tax is owed if computed tax due is less than $1,000 — confirm with a Texas CPA.'
        : highRevenueWarning
          ? 'Warning: Net profit is >= $2,000,000 — annualized total revenue likely approaches or exceeds the 2026 Texas Franchise Tax no-tax-due threshold ($2,650,000). TX Franchise Tax is NOT modeled here (above $2.65M, a franchise tax report is required, though $0 tax is owed if computed tax due is less than $1,000); check gross receipts and Texas apportionment with a CPA.'
          : 'Texas Franchise Tax is $0 when annualized total revenue is <= $2,650,000 (2026 no-tax-due threshold, Texas Comptroller; PIR Form 05-102 still required), or above $2,650,000 if computed tax due on Form 05-158 or EZ Form 05-169 is less than $1,000 (report still required). TX Franchise Tax is not modeled here.',
    };
  }
  if (code === 'WA') {
    return {
      jurisdiction: 'WA',
      modeled: false,
      category: 'wa-bo-gross-receipts',
      warningLevel: 'info',
      highRevenueWarning: false,
      shortLabel: 'WA B&O gross-receipts tax not modeled (applies to both Sole Prop & S-Corp)',
      detail: 'Washington imposes a Business & Occupation (B&O) tax on gross receipts regardless of entity structure (Sole Prop, LLC, or S-Corp; WA Dept. of Revenue). It is not modeled here because it depends on gross revenue and applies identically to both forms.',
    };
  }
  if (code === 'FL') {
    return {
      jurisdiction: 'FL',
      modeled: true,
      category: 'zero-confirmed',
      warningLevel: 'none',
      highRevenueWarning: false,
      shortLabel: '$0 FL S-Corp entity income/franchise tax (annual report fee in fees)',
      detail: 'Florida imposes $0 corporate income or franchise tax on federal S-Corporations (Fla. Stat. §220.02); include the annual Sunbiz report fee in compliance fees.',
    };
  }

  const stateHint = SCORP_UNMODELED_ENTITY_TAX_NOTES[code]
    ? ` ${SCORP_UNMODELED_ENTITY_TAX_NOTES[code]}`
    : '';
  return {
    jurisdiction: code,
    modeled: false,
    category: 'not-modeled',
    warningLevel: 'info',
    highRevenueWarning: false,
    shortLabel: 'Entity tax not modeled — check state S-Corp fee',
    detail: `Entity tax not modeled — check state S-Corp fee for ${code}. Only CA (1.5% / $800 min), IL (1.5% PPRT), and NYC (8.85% GCT) entity-level surtaxes are calculated directly.${stateHint}`,
  };
}

export function mapJurisdictionToScorpState(jurisdiction = 'TX') {
  const code = String(jurisdiction ?? 'none').trim().toLowerCase();
  if (code === 'ca') return 'ca';
  if (code === 'nyc') return 'nyc';
  if (code === 'il') return 'il';
  return 'none';
}

export function findScorpBreakEvenProfit2026({
  salaryRatio = 0.60,
  fees = 3_500,
  threshold = 200_000,
  state = 'none',
  isSSTB = false,
  maxProfit = 1_000_000,
} = {}) {
  const rawRatio = Number(salaryRatio);
  const safeRatio = Number.isFinite(rawRatio) && rawRatio >= 0.05 && rawRatio <= 0.95 ? rawRatio : 0.60;
  const safeFees = sanitizeNonNegative(fees);
  const resolvedThreshold = [200_000, 250_000, 125_000].includes(Number(threshold)) ? Number(threshold) : 200_000;
  const engineState = mapJurisdictionToScorpState(state);
  const sstbFlag = Boolean(isSSTB);

  for (let p = 20_000; p <= maxProfit; p += 1_000) {
    const res = comparePayroll({
      profit: p,
      salary: p * safeRatio,
      fees: safeFees,
      threshold: resolvedThreshold,
      state: engineState,
      isSSTB: sstbFlag,
    });
    if (res.netSavings > 0) return p;
  }
  return null;
}

export function analyzeScorpReasonableSalary2026({
  profit = 150_000,
  salary = 80_000,
  fees = 3_500,
  threshold = 200_000,
  jurisdiction = 'TX',
  isSSTB = false,
} = {}) {
  const safeProfit = sanitizeNonNegative(profit);
  const safeSalary = sanitizeNonNegative(salary);
  const safeFees = sanitizeNonNegative(fees);
  const resolvedThreshold = [200_000, 250_000, 125_000].includes(Number(threshold)) ? Number(threshold) : 200_000;
  const resolvedJurisdiction = String(jurisdiction ?? 'TX').trim().toUpperCase() || 'TX';
  const engineState = mapJurisdictionToScorpState(resolvedJurisdiction);
  const sstbFlag = Boolean(isSSTB);

  const current = comparePayroll({
    profit: safeProfit,
    salary: safeSalary,
    fees: safeFees,
    threshold: resolvedThreshold,
    state: engineState,
    isSSTB: sstbFlag,
  });

  const rawSalaryRatio = safeProfit > 0 ? safeSalary / safeProfit : 0;
  const salaryRatio = Number.isFinite(rawSalaryRatio) ? rawSalaryRatio : 0;
  const distributions = Math.max(0, current.k1Profit);
  const employerFica = Math.min(safeSalary, SOCIAL_SECURITY_LIMIT) * 0.062 + safeSalary * 0.0145;
  const employeeFica = employerFica + Math.max(0, safeSalary - resolvedThreshold) * 0.009;
  const seTaxGapBeforeFees = current.selfEmploymentTax - current.payrollTax;

  const breakEvenRatio = salaryRatio >= 0.05 && salaryRatio <= 0.95 ? salaryRatio : 0.60;
  const breakEvenProfit = findScorpBreakEvenProfit2026({
    salaryRatio: breakEvenRatio,
    fees: safeFees,
    threshold: resolvedThreshold,
    state: engineState,
    isSSTB: sstbFlag,
  });

  const entityTaxDisclosure = getScorpEntityTaxDisclosure2026(resolvedJurisdiction, safeProfit);

  const benchmarkStates = [
    {
      key: 'tx',
      code: 'TX',
      label: safeProfit >= 2_000_000
        ? 'FL Baseline ($0 Entity Tax; TX Franchise Tax not modeled)'
        : 'FL / TX ($0 Modeled; TX <=$2.65M or <$1K tax)',
      state: 'none',
    },
    { key: 'ca', code: 'CA', label: 'California (1.5% / $800 Min)', state: 'ca' },
    { key: 'il', code: 'IL', label: 'Illinois (1.5% Replacement Tax)', state: 'il' },
    { key: 'nyc', code: 'NYC', label: 'New York City (8.85% GCT)', state: 'nyc' },
  ];
  const benchmarks = {};
  for (const bm of benchmarkStates) {
    const res = comparePayroll({
      profit: safeProfit,
      salary: safeSalary,
      fees: safeFees,
      threshold: resolvedThreshold,
      state: bm.state,
      isSSTB: sstbFlag,
    });
    benchmarks[bm.key] = {
      ...bm,
      ...res,
      breakEvenProfit: findScorpBreakEvenProfit2026({
        salaryRatio: breakEvenRatio,
        fees: safeFees,
        threshold: resolvedThreshold,
        state: bm.state,
        isSSTB: sstbFlag,
      }),
    };
  }

  const sensitivityRows = [0.40, 0.50, 0.60, 0.70].map((ratio) => {
    const modeledSalary = Math.round(safeProfit * ratio);
    const res = comparePayroll({
      profit: safeProfit,
      salary: modeledSalary,
      fees: safeFees,
      threshold: resolvedThreshold,
      state: engineState,
      isSSTB: sstbFlag,
    });
    return {
      ratioPct: Math.round(ratio * 100),
      salary: modeledSalary,
      distributions: Math.max(0, res.k1Profit),
      payrollTax: res.payrollTax,
      futa: res.futa,
      stateEntityTax: res.stateEntityTax,
      qbiDelta: res.qbiDelta,
      netSavings: res.netSavings,
    };
  });

  let auditRiskFlag = 'standard';
  if (safeProfit > 0 && safeSalary === 0) {
    auditRiskFlag = 'zero-salary';
  } else if (safeProfit > 0 && safeSalary > safeProfit) {
    auditRiskFlag = 'over-profit';
  } else if (safeProfit > 0 && salaryRatio < 0.30) {
    auditRiskFlag = 'very-low';
  }

  return {
    profit: safeProfit,
    salary: safeSalary,
    fees: safeFees,
    threshold: resolvedThreshold,
    jurisdiction: resolvedJurisdiction,
    engineState,
    entityTaxDisclosure,
    isSSTB: sstbFlag,
    salaryRatio,
    distributions,
    employerFica,
    employeeFica,
    seTaxGapBeforeFees,
    breakEvenRatio,
    breakEvenProfit,
    auditRiskFlag,
    current,
    benchmarks,
    txVsNycSpread: benchmarks.tx.netSavings - benchmarks.nyc.netSavings,
    sensitivityRows,
  };
}

export function calculateSaltAndQbi2026({
  magi = 560_000,
  status = 'mfj',
  saltPaid = 45_000,
  otherItemized = 18_000,
  spouseItemizes = false,
  qbiIncome = 220_000,
  w2Wages = 80_000,
  ubiaProperty = 0,
  netCapitalGains = 0,
  materiallyParticipates = true,
  isSSTB,
  isSstb,
} = {}) {
  const safeMagi = sanitizeNonNegative(magi);
  const safeSaltPaid = sanitizeNonNegative(saltPaid);
  const safeOtherItemized = sanitizeNonNegative(otherItemized);
  const safeQbiIncome = sanitizeNonNegative(qbiIncome);
  const safeW2Wages = sanitizeNonNegative(w2Wages);
  const safeUbiaProperty = sanitizeNonNegative(ubiaProperty);
  const safeNetCapitalGains = sanitizeNonNegative(netCapitalGains);
  const activeMaterial = materiallyParticipates !== false;
  const resolvedStatus = SALT_RULES_2026.profiles[status] ? status : 'mfj';
  const spouseItemizesFlag = resolvedStatus === 'mfs' && Boolean(spouseItemizes);
  const sstbFlag = Boolean(isSSTB ?? isSstb ?? false);

  const profile = SAFE_HARBOR_PROFILES_2026[resolvedStatus];
  const salt = calculateSaltCliff({
    magi: safeMagi,
    saltPaid: safeSaltPaid,
    otherItemized: safeOtherItemized,
    status: resolvedStatus,
    spouseItemizes: spouseItemizesFlag,
  });

  const taxableIncomeBeforeQbi = salt.taxableIncome;
  const qbiThreshold = profile.qbiThreshold;
  const qbiPhaseIn = profile.qbiPhaseIn;
  const qbiPhaseOutEnd = qbiThreshold + qbiPhaseIn;

  const qbiDeduction = computeQbiDeduction({
    qbiIncome: safeQbiIncome,
    taxableIncomeBeforeQbi,
    w2Wages: safeW2Wages,
    ubiaProperty: safeUbiaProperty,
    netCapitalGains: safeNetCapitalGains,
    materiallyParticipates: activeMaterial,
    profile,
    isSSTB: sstbFlag,
  });

  const qbiWithoutMinimum = computeQbiDeduction({
    qbiIncome: safeQbiIncome,
    taxableIncomeBeforeQbi,
    w2Wages: safeW2Wages,
    ubiaProperty: safeUbiaProperty,
    netCapitalGains: safeNetCapitalGains,
    materiallyParticipates: false,
    profile,
    isSSTB: sstbFlag,
  });
  const qbiMinimumApplied = qbiDeduction > qbiWithoutMinimum;

  const qbiOverallCap = Math.max(0, taxableIncomeBeforeQbi - safeNetCapitalGains) * 0.20;
  const qbiUncappedMax = Math.min(safeQbiIncome * 0.20, qbiOverallCap);
  const qbiLostToLimitation = Math.max(0, qbiUncappedMax - qbiDeduction);
  const qbiW2OnlyCap = safeW2Wages * 0.50;
  const qbiUbiaAltCap = safeW2Wages * 0.25 + safeUbiaProperty * 0.025;
  const qbiW2Cap = Math.max(qbiW2OnlyCap, qbiUbiaAltCap);

  let qbiZone = 'none';
  if (safeQbiIncome > 0) {
    if (qbiMinimumApplied) {
      qbiZone = 'minimum-400';
    } else if (taxableIncomeBeforeQbi <= qbiThreshold) {
      qbiZone = 'full';
    } else if (taxableIncomeBeforeQbi >= qbiPhaseOutEnd) {
      qbiZone = sstbFlag ? 'phased-out' : 'w2-limited';
    } else {
      qbiZone = 'phase-in';
    }
  }

  const taxableIncomeAfterQbi = Math.max(0, taxableIncomeBeforeQbi - qbiDeduction);
  const fedWithQbi = computeFederalIncomeTax(taxableIncomeAfterQbi, profile.brackets);
  const qbiFederalTaxSavings = Math.max(0, salt.federalTax - fedWithQbi.tax);

  // Legacy $10,000 ($5,000 MFS) floor comparison to measure OBBBA SALT + QBI unlock advantage
  const legacySaltDeductible = Math.min(safeSaltPaid, salt.floor);
  const legacyItemized = legacySaltDeductible + safeOtherItemized;
  const legacyDeductionUsed = spouseItemizesFlag
    ? legacyItemized
    : Math.max(legacyItemized, salt.standardDeduction);
  const legacyTaxableBeforeQbi = Math.max(0, safeMagi - legacyDeductionUsed);
  const legacyQbiDeduction = computeQbiDeduction({
    qbiIncome: safeQbiIncome,
    taxableIncomeBeforeQbi: legacyTaxableBeforeQbi,
    w2Wages: safeW2Wages,
    ubiaProperty: safeUbiaProperty,
    netCapitalGains: safeNetCapitalGains,
    materiallyParticipates: activeMaterial,
    profile,
    isSSTB: sstbFlag,
  });
  const legacyFed = computeFederalIncomeTax(
    Math.max(0, legacyTaxableBeforeQbi - legacyQbiDeduction),
    profile.brackets,
  );
  const obbbaExtraSaltDeduction = Math.max(0, salt.deductionUsed - legacyDeductionUsed);
  const obbbaQbiUnlockBonus = Math.max(0, qbiDeduction - legacyQbiDeduction);
  const obbbaTotalTaxSavingsVsLegacy = Math.max(0, legacyFed.tax - fedWithQbi.tax);

  // Exact +$100 MAGI finite-difference combined marginal rate (holding QBI, W-2, UBIA & net capital gains constant)
  const deltaMagi = 100;
  const saltPlus = calculateSaltCliff({
    magi: safeMagi + deltaMagi,
    saltPaid: safeSaltPaid,
    otherItemized: safeOtherItemized,
    status: resolvedStatus,
    spouseItemizes: spouseItemizesFlag,
  });
  const qbiPlus = computeQbiDeduction({
    qbiIncome: safeQbiIncome,
    taxableIncomeBeforeQbi: saltPlus.taxableIncome,
    w2Wages: safeW2Wages,
    ubiaProperty: safeUbiaProperty,
    netCapitalGains: safeNetCapitalGains,
    materiallyParticipates: activeMaterial,
    profile,
    isSSTB: sstbFlag,
  });
  const fedPlus = computeFederalIncomeTax(
    Math.max(0, saltPlus.taxableIncome - qbiPlus),
    profile.brackets,
  );
  const combinedEffectiveMarginalRate = (fedPlus.tax - fedWithQbi.tax) / deltaMagi;

  const scheduleMagiPoints = resolvedStatus === 'mfs'
    ? [250_000, 252_500, 280_000, 305_000, 330_000, 353_834, 380_000]
    : [500_000, 505_000, 525_000, 550_000, 575_000, 600_000, 606_334, 650_000];

  const cliffSchedule = scheduleMagiPoints.map((ptMagi) => {
    const s = calculateSaltCliff({
      magi: ptMagi,
      saltPaid: safeSaltPaid,
      otherItemized: safeOtherItemized,
      status: resolvedStatus,
      spouseItemizes: spouseItemizesFlag,
    });
    const q = computeQbiDeduction({
      qbiIncome: safeQbiIncome,
      taxableIncomeBeforeQbi: s.taxableIncome,
      w2Wages: safeW2Wages,
      ubiaProperty: safeUbiaProperty,
      netCapitalGains: safeNetCapitalGains,
      materiallyParticipates: activeMaterial,
      profile,
      isSSTB: sstbFlag,
    });
    return {
      magi: ptMagi,
      effectiveSaltCap: s.effectiveSaltCap,
      deductibleSalt: s.deductibleSalt,
      saltLostToPhaseout: s.saltLostToPhaseout,
      recommendsItemizing: s.recommendsItemizing,
      statutoryMarginalRate: s.statutoryMarginalRate,
      effectiveMarginalRate: s.effectiveMarginalRate,
      cliffActive: s.cliffActive,
      capZone: s.capZone,
      qbiDeduction: q,
    };
  });

  return {
    status: resolvedStatus,
    statusLabel: salt.statusLabel,
    magi: safeMagi,
    saltPaid: safeSaltPaid,
    otherItemized: safeOtherItemized,
    spouseItemizes: spouseItemizesFlag,
    qbiIncome: safeQbiIncome,
    w2Wages: safeW2Wages,
    ubiaProperty: safeUbiaProperty,
    netCapitalGains: safeNetCapitalGains,
    materiallyParticipates: activeMaterial,
    isSSTB: sstbFlag,
    salt,
    qbi: {
      threshold: qbiThreshold,
      phaseIn: qbiPhaseIn,
      phaseOutEnd: qbiPhaseOutEnd,
      taxableIncomeBeforeQbi,
      deduction: qbiDeduction,
      uncappedMax: qbiUncappedMax,
      overallCap: qbiOverallCap,
      lostToLimitation: qbiLostToLimitation,
      w2Cap: qbiW2Cap,
      w2UbiaCap: qbiW2Cap,
      w2OnlyCap: qbiW2OnlyCap,
      ubiaAltCap: qbiUbiaAltCap,
      ubiaProperty: safeUbiaProperty,
      netCapitalGains: safeNetCapitalGains,
      materiallyParticipates: activeMaterial,
      minimumApplied: qbiMinimumApplied,
      zone: qbiZone,
      federalTaxSavings: qbiFederalTaxSavings,
    },
    taxableIncomeBeforeQbi,
    taxableIncomeAfterQbi,
    federalTaxBeforeQbi: salt.federalTax,
    federalTaxAfterQbi: fedWithQbi.tax,
    statutoryMarginalRateAfterQbi: fedWithQbi.marginalRate,
    saltEffectiveMarginalRate: salt.effectiveMarginalRate,
    combinedEffectiveMarginalRate,
    obbbaComparison: {
      legacySaltFloor: salt.floor,
      legacySaltDeductible,
      legacyQbiDeduction,
      legacyFederalTax: legacyFed.tax,
      obbbaExtraSaltDeduction,
      obbbaQbiUnlockBonus,
      obbbaTotalTaxSavingsVsLegacy,
    },
    cliffSchedule,
  };
}
