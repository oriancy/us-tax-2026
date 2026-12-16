#![recursion_limit = "256"]
mod calculators;

use calculators::{
    calculate_jan15_penalty_2026, calculate_mega_backdoor_roth, calculate_mileage_2026,
    calculate_salt_cliff, compare_payroll, compute_safe_harbor_2026,
};
use serde_json::{json, Map, Value};
use std::env;
use std::io::{self, BufRead, Write};
use std::process;

const VERSION: &str = "1.0.3";
const DISCLAIMER: &str = "Educational estimate only (Pub. L. 119-21 / IRS Rev. Proc. 2025-32 / Notice 2025-67 / IR-2026-144). Not tax, legal, or investment advice.";

fn links() -> Value {
    json!({
        "web": "https://ledgerandlaw.oriancy.com/",
        "iosApp": "https://ledgerandlaw.oriancy.com/ios-app.html",
        "taxPack": "https://ledgerandlaw.oriancy.com/tax-pack-2026.html",
    })
}

fn mcp_tools() -> Value {
    json!([
        {
            "name": "us_tax_2026_salt_cliff",
            "description": "Calculate 2026 OBBBA ($40,400 base cap / $20,200 MFS) SALT deduction phase-down cliff ($505K-$606,333 MAGI, 30% slope, up to 45.5% effective marginal rate) under Pub. L. 119-21 §70120.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "magi": { "type": "number", "description": "2026 Modified Adjusted Gross Income (USD)" },
                    "saltPaid": { "type": "number", "description": "State and local taxes paid (USD)" },
                    "otherItemized": { "type": "number", "description": "Other itemized deductions e.g. mortgage/charity (USD)", "default": 0 },
                    "status": { "type": "string", "enum": ["mfj", "single", "hoh", "mfs"], "default": "mfj" },
                    "spouseItemizes": { "type": "boolean", "description": "For MFS only: whether spouse itemizes (IRC §63(c)(6)(A))", "default": false }
                },
                "required": ["magi", "saltPaid"]
            }
        },
        {
            "name": "us_tax_2026_scorp_vs_llc",
            "description": "Compare 2026 Sole Proprietor / Single-Member LLC vs. S-Corp net annual tax after $184,500 FICA cap, permanent 20% QBI §199A(c)(4)(A) salary haircut, FUTA, CPA fees, and CA/IL/NYC state entity taxes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profit": { "type": "number", "description": "Annual net business profit before owner salary (USD)" },
                    "salary": { "type": "number", "description": "Reasonable W-2 owner salary (USD)" },
                    "fees": { "type": "number", "description": "Annual added payroll + Form 1120-S CPA fees (USD)", "default": 3500 },
                    "threshold": { "type": "number", "description": "Additional Medicare threshold: 200000 Single, 250000 MFJ, 125000 MFS", "default": 200000 },
                    "state": { "type": "string", "enum": ["none", "ca", "il", "nyc"], "default": "none" },
                    "isSSTB": { "type": "boolean", "description": "Specified Service Trade or Business under IRC §199A", "default": false }
                },
                "required": ["profit", "salary"]
            }
        },
        {
            "name": "us_tax_2026_1099_safe_harbor",
            "description": "Compute 2026 1099 Form 1040-ES quarterly safe harbor payments (IRC §6654 100%/110%/90%), 92.35% Schedule SE, $184,500 OASDI cap, and Q4 Jan 15 8% IRS penalty (IR-2026-144).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "netSelfEmploymentIncome": { "type": "number", "description": "Projected 2026 net 1099 profit (USD)" },
                    "otherW2Wages": { "type": "number", "default": 0 },
                    "priorYearAGI": { "type": "number", "description": "2025 Form 1040 AGI (USD)", "default": 0 },
                    "priorYearTotalTax": { "type": "number", "description": "2025 Form 1040 Line 24 total tax (USD)", "default": 0 },
                    "annualWithholding": { "type": "number", "default": 0 },
                    "q1Paid": { "type": "number", "default": 0 },
                    "q2Paid": { "type": "number", "default": 0 },
                    "q3Paid": { "type": "number", "default": 0 },
                    "filingStatus": { "type": "string", "enum": ["single", "mfj", "hoh", "mfs"], "default": "single" },
                    "applyQbiDeduction": { "type": "boolean", "default": true },
                    "isSSTB": { "type": "boolean", "default": false }
                },
                "required": ["netSelfEmploymentIncome"]
            }
        },
        {
            "name": "us_tax_2026_mega_backdoor_roth",
            "description": "Calculate 2026 after-tax Mega Backdoor Roth space under IRC §415(c) ($72,000 cap, $24,500 deferral, $8,000 age 50+ / $11,250 age 60-63 super catch-up, SECURE 2.0 §603 mandatory Roth catch-up > $150K FICA).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "age": { "type": "number", "description": "Taxpayer age at year-end 2026" },
                    "salary": { "type": "number", "description": "W-2 compensation (USD)" },
                    "employeeDeferral": { "type": "number", "description": "Pre-tax + Roth 401(k) employee deferral (USD)" },
                    "employerMatch": { "type": "number", "default": 0 },
                    "annualReturn": { "type": "number", "default": 7 }
                },
                "required": ["age", "salary", "employeeDeferral"]
            }
        },
        {
            "name": "us_tax_2026_split_mileage",
            "description": "Calculate 2026 IRS split-year business mileage deduction: 72.5 cents/mile H1 (Jan-Jun, Notice 2026-10) and 76.0 cents/mile H2 (Jul-Dec, Announcement 2026-11).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "h1Miles": { "type": "number", "description": "Business miles driven Jan 1 - Jun 30, 2026", "default": 0 },
                    "h2Miles": { "type": "number", "description": "Business miles driven Jul 1 - Dec 31, 2026", "default": 0 },
                    "marginalRate": { "type": "number", "description": "Federal marginal income tax rate as decimal (e.g. 0.24)", "default": 0.24 },
                    "entityType": { "type": "string", "enum": ["schedule-c", "scorp"], "default": "schedule-c" }
                }
            }
        }
    ])
}

fn attach_meta(mut val: Value) -> Value {
    if let Some(obj) = val.as_object_mut() {
        obj.insert("disclaimer".to_string(), json!(DISCLAIMER));
        obj.insert("references".to_string(), links());
    }
    val
}

fn invoke_tool(name: &str, args: &Value) -> Result<Value, String> {
    let base = match name {
        "us_tax_2026_salt_cliff" => calculate_salt_cliff(args),
        "us_tax_2026_scorp_vs_llc" => compare_payroll(args),
        "us_tax_2026_1099_safe_harbor" => {
            let has_q = args.get("q1Paid").is_some()
                || args.get("q2Paid").is_some()
                || args.get("q3Paid").is_some();
            if has_q {
                calculate_jan15_penalty_2026(args)
            } else {
                compute_safe_harbor_2026(args)
            }
        }
        "us_tax_2026_mega_backdoor_roth" => calculate_mega_backdoor_roth(args),
        "us_tax_2026_split_mileage" => calculate_mileage_2026(args),
        _ => return Err(format!("Unknown tool: {name}")),
    };
    Ok(attach_meta(base))
}

fn handle_mcp_message(msg: &Value) -> Option<Value> {
    let obj = msg.as_object()?;
    let id = obj.get("id").cloned().unwrap_or(Value::Null);
    let method = obj.get("method").and_then(Value::as_str).unwrap_or("");
    if method == "notifications/initialized" {
        return None;
    }
    if method == "initialize" {
        return Some(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "us-tax-2026", "version": VERSION }
            }
        }));
    }
    if method == "tools/list" {
        return Some(json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": mcp_tools() } }));
    }
    if method == "tools/call" {
        let params = obj.get("params").and_then(Value::as_object);
        let name = params
            .and_then(|p| p.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let empty = Value::Object(Map::new());
        let args = params.and_then(|p| p.get("arguments")).unwrap_or(&empty);
        let res = match invoke_tool(name, args) {
            Ok(data) => json!({
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&data).unwrap_or_default() }]
            }),
            Err(err) => json!({
                "isError": true,
                "content": [{ "type": "text", "text": err }]
            }),
        };
        return Some(json!({ "jsonrpc": "2.0", "id": id, "result": res }));
    }
    Some(json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": -32601, "message": format!("Method not found: {method}") }
    }))
}

fn start_mcp_server() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();
    for line in stdin.lock().lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let resp = match serde_json::from_str::<Value>(trimmed) {
            Ok(msg) => handle_mcp_message(&msg),
            Err(err) => Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": err.to_string() }
            })),
        };
        if let Some(r) = resp {
            let _ = writeln!(out, "{r}");
            let _ = out.flush();
        }
    }
}

fn parse_flags(argv: &[String]) -> Map<String, Value> {
    let mut out = Map::new();
    let mut i = 0;
    while i < argv.len() {
        if let Some(k) = argv[i].strip_prefix("--") {
            match argv.get(i + 1) {
                Some(n) if !n.starts_with("--") => {
                    out.insert(k.to_string(), Value::String(n.clone()));
                    i += 1;
                }
                _ => {
                    out.insert(k.to_string(), Value::Bool(true));
                }
            }
        }
        i += 1;
    }
    out
}

fn num_flag(f: &Map<String, Value>, key: &str, fallback: f64) -> f64 {
    f.get(key)
        .and_then(|v| v.as_str().and_then(|s| s.parse::<f64>().ok()))
        .filter(|n| n.is_finite())
        .unwrap_or(fallback)
}

fn str_flag<'a>(f: &'a Map<String, Value>, key: &str, fallback: &'a str) -> &'a str {
    f.get(key).and_then(Value::as_str).unwrap_or(fallback)
}

fn bool_flag(f: &Map<String, Value>, key: &str) -> bool {
    f.get(key).is_some()
}

fn main() {
    let argv: Vec<String> = env::args().skip(1).collect();
    if argv.iter().any(|a| a == "--mcp") {
        start_mcp_server();
        return;
    }
    let cmd = argv.first().map(String::as_str).unwrap_or("");
    if cmd.is_empty() || cmd == "--help" || cmd == "-h" {
        println!(
            "us-tax-2026 v{VERSION} — Deterministic 2026 U.S. Tax Engine (CLI + MCP Server)\n\
Usage:\n\
  us-tax-2026 --mcp                                        Start stdio MCP server for Claude/Cursor\n\
  us-tax-2026 salt --magi 560000 --salt 45000 [--other 18000] [--status mfj|single|hoh|mfs]\n\
  us-tax-2026 scorp --profit 150000 --salary 80000 [--fees 3500] [--state none|ca|il|nyc] [--sstb]\n\
  us-tax-2026 safeharbor --profit 185000 [--prior-tax 42000] [--prior-agi 175000] [--status single|mfj]\n\
  us-tax-2026 roth --age 38 --salary 220000 --deferral 24500 [--match 10000]\n\
  us-tax-2026 mileage --h1 6000 --h2 6000 [--rate 0.24]\n\
\n\
Interactive Web & iOS v1.2 App: https://ledgerandlaw.oriancy.com/"
        );
        return;
    }

    let f = parse_flags(&argv[1..]);
    let res = match cmd {
        "salt" => invoke_tool(
            "us_tax_2026_salt_cliff",
            &json!({
                "magi": num_flag(&f, "magi", 560_000.0),
                "saltPaid": num_flag(&f, "salt", 45_000.0),
                "otherItemized": num_flag(&f, "other", 18_000.0),
                "status": str_flag(&f, "status", "mfj"),
                "spouseItemizes": bool_flag(&f, "spouse-itemizes"),
            }),
        ),
        "scorp" => invoke_tool(
            "us_tax_2026_scorp_vs_llc",
            &json!({
                "profit": num_flag(&f, "profit", 150_000.0),
                "salary": num_flag(&f, "salary", 80_000.0),
                "fees": num_flag(&f, "fees", 3_500.0),
                "threshold": num_flag(&f, "threshold", 200_000.0),
                "state": str_flag(&f, "state", "none"),
                "isSSTB": bool_flag(&f, "sstb"),
            }),
        ),
        "safeharbor" => invoke_tool(
            "us_tax_2026_1099_safe_harbor",
            &json!({
                "netSelfEmploymentIncome": num_flag(&f, "profit", 185_000.0),
                "otherW2Wages": num_flag(&f, "w2", 0.0),
                "priorYearAGI": num_flag(&f, "prior-agi", 175_000.0),
                "priorYearTotalTax": num_flag(&f, "prior-tax", 42_000.0),
                "annualWithholding": num_flag(&f, "withheld", 0.0),
                "filingStatus": str_flag(&f, "status", "single"),
                "isSSTB": bool_flag(&f, "sstb"),
            }),
        ),
        "roth" => invoke_tool(
            "us_tax_2026_mega_backdoor_roth",
            &json!({
                "age": num_flag(&f, "age", 38.0),
                "salary": num_flag(&f, "salary", 220_000.0),
                "employeeDeferral": num_flag(&f, "deferral", 24_500.0),
                "employerMatch": num_flag(&f, "match", 10_000.0),
                "annualReturn": num_flag(&f, "return", 7.0),
            }),
        ),
        "mileage" => invoke_tool(
            "us_tax_2026_split_mileage",
            &json!({
                "h1Miles": num_flag(&f, "h1", 6_000.0),
                "h2Miles": num_flag(&f, "h2", 6_000.0),
                "marginalRate": num_flag(&f, "rate", 0.24),
                "entityType": str_flag(&f, "entity", "schedule-c"),
            }),
        ),
        _ => Err(format!("Unknown command: {cmd}. Run with --help.")),
    };

    match res {
        Ok(val) => println!("{}", serde_json::to_string_pretty(&val).unwrap_or_default()),
        Err(err) => {
            eprintln!("{err}");
            process::exit(1);
        }
    }
}
