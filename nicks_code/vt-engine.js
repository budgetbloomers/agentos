/* VT ENGINE — Vehicle Tracking analytics (Spec Kit 071, specs/071-vehicle-tracking-analytics/).
 *
 * THE ENGINE DECIDES, THE PAGE PAINTS. Every VT figure, status, rate, rating and verdict is
 * computed here and nowhere else: PULSE's VT pages, the published digest, the Worker and Agent
 * Analytics only carry and paint what this file returns. Pure functions only — no DOM, no fetch,
 * no clock (every "today" is passed in), the input book is never mutated.
 *
 * Loads two ways (plan "companion-file pattern"): a classic <script src="vt-engine.js" data-inline>
 * from PULSE (works from file://; prepare-site inlines it) → window.VTEngine, and require() in the
 * Node suites → module.exports.
 *
 * Rules: VT_RULES below is the operative copy of specs/vt_engine_rules.json — change both together
 * with a dated _changes[] entry; diagnostics/verify-vt-rules.mjs fails on drift and on any rule
 * literal written outside the @vt-rules block.
 *
 * Pipeline:  detect → parseBi / parseSm / parseSchedulers (PII dropped here) → merge (case book +
 * events, FR-011..015) → model (MTD / weeks / days at agent, TL, sub-campaign, lead source, floor)
 * → rating (spec §6) → digest (plan §P).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VTEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* @vt-rules start */
var VT_RULES = {
  "version": "vt-2.1",
  "detection": {
    "vtBiFitted": {
      "requireHeaders": ["installation status","vehicle reg number","box number","unit type","case number","created by"],
      "nameHint": "fitted",
      "runBefore": ["bi","inactive"],
      "footerPattern": "^Applied filters:"
    },
    "vtBiInactive": {
      "sameHeadersAs": "vtBiFitted",
      "decidedBy": "contract status: every row that states one is Inactive; with no rows, the filter line",
      "statusColumn": "contract status",
      "activeStatus": "Active",
      "emptyFooterPattern": "Contract Status is Inactive"
    },
    "vtSchedMissed": {"requireHeaders":["missedandscheduledfitment","fitment date","case number","created by"],"footerPattern":"^No filters applied"},
    "vtSchedulers": {
      "sheetName": "Schedulers Data",
      "requireHeaders": ["month","date","agent","case number","result"],
      "readColumns": ["date","agent","sale count","gwp","case number","campaign/partner","referring agent","scheduler","result","date scheduled"],
      "takeOnly": ["case number","date","gwp","campaign/partner","referring agent","scheduler","result","date scheduled"],
      "optional": false,
      "reUploadable": true,
      "retiredName": "vtOpeningBook (spec 071) - the same sheet, which only took the sale date; the kind 'opening_book' stays legal on stored rows and old receipts"
    },
    "filenameDate": {"pattern":"(\\d{2})(\\d{2})(\\d{2})(?=\\D*\\.xlsx?$)","order":"ddmmyy","century":2000,"fallback":"todaySAST+warning","contents":"the newest day inside the file, when it is in the same business month as the day the file was saved; tried after the name and before the saved day"},
    "refuseIn": ["ops.detectSource","pulse.rakeDetect","relay.archiveUpload"]
  },
  "columns": {
    "bi": {
      "byPosition": true,
      "caseNumber": "AS",
      "unitType": "Y",
      "bundle": "Z",
      "chargeEx": "X",
      "chargeCheck": "AD",
      "installedOn": "Q",
      "contractCreatedOn": "O",
      "createdBy": "L",
      "sourcePartner": "AP",
      "contractStatus": "B",
      "deactivateOn": "P"
    },
    "biOptional": ["contractStatus","deactivateOn"],
    "sm": {"caseNumber":"C","productType":"J","attempt":"L","bundle":"M","apptOn":"R","createdBy":"S","outcome":"U","sourcePartner":"A"},
    "schedulers": {
      "byPosition": true,
      "saleDate": "B",
      "agent": "C",
      "saleCount": "D",
      "gwp": "E",
      "caseNumber": "F",
      "campaignRaw": "H",
      "referringAgent": "I",
      "scheduler": "J",
      "result": "K",
      "apptOn": "M",
      "discard": ["A","G","L","N","O","P","Q","R"],
      "resultAppliesTo": ["scheduled","missed","cancelled"],
      "resultFittedIsNeverApplied": true,
      "addsClosedMonth": "only once a BI Active of that month's last working day is loaded: the unfitted sales alone would pull its Fitment Rate down"
    },
    "biInactive": {
      "byName": true,
      "caseNumber": "case number",
      "contractStatus": "contract status",
      "deactivateOn": "contract deactivate date",
      "contractCreatedOn": "contract create date",
      "unitType": "the first of two 'unit type' columns, else 'marketing type', else the only 'unit type'",
      "optional": { "createdBy": "created by", "sourcePartner": "source partner", "bundle": "product bundle" }
    },
    "discardAll": "every column not listed above — including Schedulers Data col G 'Customer Contact' — plus customer name, mobile, registration, chassis, box, account/contract numbers, consultants, fitment partner and last modified by",
    "dateSerial": "Excel 1900 serial, integer part; text dates refused"
  },
  "vtUnitTypes": ["BEAME","MXV","Matrix Vision"],
  "status": {
    "values": ["scheduled","missed","fitted","cancelled"],
    "fromBi": "fitted",
    "fromSm": {"Scheduled Fitment":"scheduled","Missed Fitment":"missed"},
    "sameExtractPrecedence": ["cancelled","fitted","missed","scheduled"],
    "acrossExtracts": "newer extract decides between missed and scheduled",
    "terminal": ["fitted"],
    "open": ["scheduled","missed"],
    "sticky": true,
    "olderExtractMayChangeStatus": false,
    "cancelledFrom": ["dropped","deactivated"],
    "cancellation": {
      "reasons": ["dropped","deactivated"],
      "dropped": {
        "from": ["scheduled","missed"],
        "completeDay": ["bi_fitted","sched_missed"],
        "absentFrom": "both files of the extract day",
        "trigger": "the commit of the second file of an extract day, only when no later extract day is complete",
        "onDate": "that extract day",
        "until": "the first BI Inactive upload",
        "returns": "seen again in a file of that extract day or later: takes that file's status"
      },
      "deactivated": {
        "from": "bi",
        "when": "Contract Deactivate Date (P) not blank, or Contract Status (B) not blank and not activeStatus",
        "activeStatus": "Active",
        "onDate": "the deactivate date, never before the case's previous status day nor after the extract day; no date: the extract day",
        "winsOverFitted": true,
        "returns": "a newer BI row that is Active with no deactivate date: fitted"
      },
      "biInactive": {
        "reason": "deactivated",
        "from": "bi_inactive",
        "when": "a Vehicle Tracking case with an inactive line and no active line in the file",
        "notWhen": "BI Active carried the case on the file's day or later",
        "adds": "a case the book has never held and a loaded BI Active of its cancellation day or later does not carry, as a Cancelled sale of the contract create day with its seller; no fitment and no value; never one of a closed business month whose final BI Active is not loaded",
        "changesOnly": ["status","statusOn","cancelReason"]
      },
      "reported": {
        "reason": "reported",
        "from": "schedulers_data",
        "when": "Result Cancelled on the newest Schedulers Data, for a case that is new to the book or still open",
        "onDate": "the sheet's day; for a new case never after the end of the business month it was sold in",
        "returns": "BI Active carries it: fitted; a later sheet says Scheduled or Missed: that status"
      },
      "fitDoneKeepsInstall": true
    }
  },
  "saleDay": {
    "basis": "first_seen",
    "basisPrecedence": ["schedulers_data","opening_book","first_seen"],
    "schedulersData": "takes Schedulers Data col B for its cases and outranks both other bases (plan U-4)",
    "openingBook": "RETIRED (spec 072 U-1): the 071 opening book took the same sheet's col B. Stored rows keep the basis, which still outranks first_seen",
    "openingWithoutDate": "null - in play, never counted as a sale on any day",
    "goLive": "unknown",
    "saleDateColumn": null
  },
  "fittedDay": {"from":["bi.installedOn","bi.contractCreatedOn"]},
  "apptDay": {"from":"sm.apptOn"},
  "identity": {
    "sellerFrom": ["sm.createdBy","bi.createdBy"],
    "stripSuffixes": [" - Panimax"],
    "collapseWhitespace": true,
    "caseFold": true,
    "chain": ["exact","alias","near","first_last"],
    "nearMinTokenLength": 4,
    "unmatched": "excluded from agent rows; counted on the receipt and in floor.unmatched",
    "creditOverrides": {}
  },
  "leadSources": {
    "map": {
      "RevX": "revx",
      "Tracking Empire / Shawn Langley": "tracking_empire",
      "Jag Web Marketing- Panimax": "jag",
      "Afrilead- Panimax": "afrilead",
      "Sales Enablement": "sales_enablement",
      "Panimax - New Sales": {"ifSellerTeam":{"referral":"referral"},"else":"predictive"}
    },
    "unknown": "other",
    "groups": {"lead_gen":["revx","tracking_empire","jag","afrilead"],"predictive":["predictive"],"referral":["referral"],"other":["sales_enablement","other"]},
    "labels": {
      "revx": "Revx",
      "tracking_empire": "Tracking Empire",
      "jag": "Jag",
      "afrilead": "Afrilead",
      "predictive": "Predictive",
      "referral": "Referral",
      "sales_enablement": "Sales Enablement",
      "other": "Other",
      "lead_gen": "Lead Gen"
    }
  },
  "derived": {
    "campaignFromLeadSource": {
      "revx": "Revx",
      "tracking_empire": "Tracking Empire",
      "jag": "Jag",
      "afrilead": "Afrilead",
      "predictive": "Predictive",
      "referral": "Referral Agent",
      "sales_enablement": "Sales Enablement"
    },
    "referralCampaign": "Referral Agent",
    "gwpFromBundleStatuses": [
      "fitted"
    ],
    "bundleGwp": {
      "Beam-e Budget & MyPanic Family Hardware": 99,
      "Beam-e Budget & MyPanic Single Hardware": 99,
      "Beam-e Budget Hardware": 99,
      "Beame Plus Budget & MyPanic Single Hardware": 149,
      "Matrix Bike Budget & MyPanic Single Hardware": 189,
      "Matrix Bike Budget & MyPanic Single Recovery Budget Hardware": 189,
      "Matrix Bronze Budget & MyPanic Single Hardware": 189,
      "Matrix Bronze Budget & MyPanic Single Recovery Budget Hardware": 189,
      "Matrix Bronze Budget Hardware": 189,
      "Matrix Bronze Recovery Budget Hardware": 179,
      "Matrix Commercial Budget & MyPanic Single Hardware": 458,
      "Matrix Gold Budget & MyPanic Single Hardware": 229,
      "Matrix Gold Budget & MyPanic Single Recovery Budget Hardware": 229,
      "Matrix Gold Budget Hardware": 219,
      "Matrix Gold Recovery Budget Hardware": 219,
      "Matrix Plant Budget & MyPanic Single Hardware": 199,
      "Matrix Plant Budget & MyPanic Single Recovery Budget Hardware": 199,
      "Matrix Silver Budget & MyPanic Family Hardware": 209,
      "Matrix Silver Budget & MyPanic Single Hardware": 209,
      "Matrix Silver Budget & MyPanic Single Recovery Budget Hardware": 209,
      "Matrix Silver Budget Hardware": 199,
      "Matrix Silver Recovery Budget Hardware": 199,
      "Matrix Vision Budget Hardware": 359
    },
    "smOptional": {
      "scheduler": "scheduled by",
      "referring": "referring agent"
    }
  },
  "teams": {
    "fromCampaignRaw": "^Matrix Vehicle Tracking - (Digital|Predictive|Referral|Scheduling)\\s*$",
    "keys": {"Digital":"digital","Predictive":"predictive","Referral":"referral","Scheduling":"scheduling"},
    "notRated": [],
    "noTarget": "Target <= 0, '-' or blank"
  },
  "periods": {
    "periodStartDay": 26,
    "cycleKeyBy": "month the cycle ends in (cycle-YYYY-MM, worker/src/cycle.mjs)",
    "weekStart": "Mon",
    "weekEnd": "Sat",
    "sundayJoins": "week of the preceding Monday",
    "weeksClippedToCycle": true,
    "workingDay": "Mon-Fri and not dataOnlyDay (SA public holidays + extraHolidays)",
    "extraHolidays": ["2026-11-04"],
    "saturday": "data, not a working day",
    "hrsAheadAsAtOffsetDays": 1,
    "hrsAheadBasis": "frozen: hrsAsAt = latest extract + hrsAheadAsAtOffsetDays. NEVER TODAY(). Decision D5.",
    "weekWindow": "date >= week start AND date < week start + 7",
    "leadTimeBuckets": [
      {"k":"h24","label":"24","days":0},
      {"k":"h48","label":"48","days":1},
      {"k":"h72","label":"72","days":2},
      {"k":"h72pIn","label":"72+ in cycle","minDays":3,"cutoff":"cycle.to","cutoffOp":"<="},
      {"k":"h72pOut","label":"72+ out cycle","minDays":3,"cutoff":"cycle.to","cutoffOp":">"},
      {"k":"past","label":"Past due","maxDays":-1}
    ]
  },
  "guards": {"thinBiShare":0.9,"thinSmShare":0.4,"uploadGapWorkingDays":1},
  "vat": 1.15,
  "reports": {
    "inPlay": "sold in cycle OR (sold earlier AND (open at any time in cycle OR fitted in cycle))",
    "columns": [
      {"id":"sales","label":"Sales","f":"count(set)","basis":"saleDay; MTD = inPlay"},
      {"id":"current","label":"Current","f":"count(set where saleDay >= cycle.from)","basis":"saleDay","mtdOnly":true},
      {"id":"rollover","label":"Rollover","f":"count(set where saleDay < cycle.from or saleDay null)","basis":"saleDay","mtdOnly":true},
      {"id":"fitted","label":"Fitted","f":"count(set where status=fitted)","basis":"status as at"},
      {"id":"scheduled","label":"Scheduled","f":"count(set where status=scheduled)","basis":"status as at"},
      {"id":"missed","label":"Missed","f":"count(set where status=missed)","basis":"status as at"},
      {
        "id": "cancelled",
        "label": "Cancelled",
        "f": "count(set where status=cancelled); 0 when none",
        "basis": "status as at (the event's day: the complete extract day it dropped out, or the deactivate date)"
      },
      {"id":"fitRate","label":"Fitted Rate %","f":"fitted / sales"},
      {"id":"missRate","label":"Missed Rate %","f":"missed / sales"},
      {"id":"schedRate","label":"Scheduled Rate %","f":"scheduled / sales"},
      {"id":"canRate","label":"Cancellation %","f":"cancelled / sales"},
      {"id":"fitDone","label":"Fitments done","f":"count(cases fitted, or fitted and later deactivated, fittedDay in window)","basis":"fittedDay"},
      {"id":"missAppt","label":"Missed appointments","f":"count(events to=missed, apptDay in window)","basis":"apptDay"},
      {"id":"due","label":"Due to fit","f":"count(open scheduled, apptDay in window)","basis":"apptDay"},
      {"id":"hrsAhead","label":"Hrs Ahead 24/48/72/72+/Past due","f":"bucket(apptDay - asAt) over open scheduled","basis":"asAt","mtdOnly":true},
      {"id":"hrsShare","label":"Hrs Ahead share vs budget","f":"bucket / open scheduled","mtdOnly":true,"levels":["team","sub","floor"]},
      {"id":"workingDays","label":"Working days","f":"working days from max(cycle.from, agent start, first tracked day) to last extract"},
      {"id":"spd","label":"SPD","f":"current / workingDays"},
      {"id":"target","label":"Target SPD","f":"Agent List Target; team = sum"},
      {"id":"toTarget","label":"% to target","f":"spd / target; teams: sum(current of targeted agents) / sum(target x workingDays)"},
      {"id":"fitBudget","label":"Fitment budget %","f":"budgets[cycle].fitment[sub][tenure]"},
      {"id":"canBudget","label":"Cancellation budget %","f":"budgets[cycle].cancelled[sub]"},
      {"id":"value","label":"Fitted value (incl VAT, Charge Amount basis)","f":"sum(chargeEx of fitted) * vat","basis":"fittedDay"},
      {"id":"noSaleDay","label":"Sales without a sale day","f":"count(set where saleDay null)","mtdOnly":true,"showWhenPositive":true}
    ],
    "totals": "sum of counts; rates = ratio of sums",
    "absent": "—",
    "schedulerPivots": {
      "built": true,
      "scopes": ["referral","predictive","lead_gen","all"],
      "scope": "allData",
      "percentBase": "schedulerGrandTotal",
      "outcomes": ["fitted","scheduled","cancelled","missed"],
      "divideByZeroSafe": true
    },
    "personDimensions": [
      {"k":"agent","label":"Agent","from":"the engine's resolved seller (Salesforce Created By)"},
      {"k":"referrer","label":"Referring Agent","from":"Schedulers Data col I, where it is not 0"},
      {"k":"scheduler","label":"Scheduler","from":"Schedulers Data col J"}
    ],
    "gwp": {
      "fitted": "sum of Schedulers Data col E where status == fitted",
      "total": "sum of Schedulers Data col E in view",
      "lost": "sum of Schedulers Data col E where status in (cancelled, missed)",
      "source": "Schedulers Data col E, hand-typed, whole rand",
      "notSource": "NOT the engine's BI Fitted value (charge ex VAT x vat), which is a different measure (spec A7). Both are shown, each named; neither is adjusted to match the other."
    },
    "upcomingFitments": {
      "startAt": "MINIFS(apptOn where status == scheduled)",
      "countPerDate": "cases with that apptOn and status scheduled",
      "sharePerDate": "count / total scheduled pipeline",
      "horizonDays": 16,
      "tailLabel": "Later dates / not shown",
      "scope": "all bookings including rollovers, regardless of view"
    },
    "rolloverFollowUp": {
      "columns": ["sales","fitted","scheduled","cancelled","missed","open","fittedPct","openPct","gwpFitted","gwpOpen"],
      "openToAction": "scheduled + cancelled + missed",
      "alwaysPreCycle": true
    }
  },
  "rating": {
    "floor": 0.5,
    "window": "per driver, the VAS composite's own windows: Fitment Rate and Conversion business month to date; Target Achievement, QA and Talk Time the last windowSessions worked sessions; Attendance the last windowSessions scheduled shifts",
    "windowSessions": 5,
    "minCases": 5,
    "minTrackedDays": 5,
    "minInPlayToRate": 1,
    "noOwnSales": ["scheduling"],
    "renormalise": true,
    "lowerIsBetter": "att = clamp(target / value, 0, 1); value 0 -> 1 (kept in the engine; no driver uses it since vt-1.2)",
    "points": "round(w * clamp((att - floor) / (1 - floor), 0, 1), 1)",
    "score": "round(min(100, sum(points) / sum(measured w) * 100), 1)",
    "scoredBy": "CompositeCore.score (nicks_code/composite-core.js) - the very function the VAS agent card scores through",
    "vasInputs": "targets (targetAch, qa, talk, attendance) and convMinDataDays come from specs/composite_rules.json through PULSE (opts.vas), never copied here; without them those drivers are unmeasured",
    "vasWindowEnd": "QA, Talk Time and Attendance read the VAS register / dialler / QA files up to the newest day those files cover inside the business month (PULSE vtVasInputs.through), never cut at the newest VT upload; Target Achievement counts only worked sessions on days the VT files cover; Fitment Rate, Target Achievement and Conversion say they are waiting for the Vehicle Tracking uploads when those files have not reached the business month",
    "workedSession": "a cycle day the agent was employed and actually worked: the dialler rule an unnamed campaign follows (act = talk > 0; HDCA 0.5; terminated 0), Saturdays and public holidays never a shift (dataOnlyDay), excused leave out of Employed (excusedShare) - PULSE's own helpers on S.att + S.calls",
    "targetAchFallback": "no worked session known (no dialler or register rows for the agent) - sales per working day this month / target, from minTrackedDays tracked days, as vt-1.4",
    "penalties": 0,
    "drivers": [
      {"k": "fitRate", "label": "Fitment Rate", "w": 15, "dir": "higher", "window": "month", "value": "reports.fitRate (MTD in play)", "target": "budgets[cycle].fitment[sub][tenure] - an in-app entry for the cycle wins (vt_cycle_targets)", "note": "Out of every 100 of your sales in play this month, how many are fitted. A missed or cancelled sale is a sale not fitted, so it counts here, once."},
      {"k": "targetAch", "label": "Target Achievement", "w": 20, "dir": "higher", "window": "sessions", "value": "sales on your last windowSessions worked sessions / (Agent List daily target x those sessions) x 100", "target": "the VAS composite's targets.targetAch", "note": "How close your sales on your last five worked days come to your daily target."},
      {"k": "qa", "label": "QA Score", "w": 15, "dir": "higher", "window": "sessions", "value": "average QA score of the evaluations dated on your last windowSessions worked sessions", "target": "the VAS composite's targets.qa", "note": "Your average QA score on the calls of your last five worked days."},
      {"k": "conv", "label": "Conversion", "w": 15, "dir": "higher", "window": "month", "value": "sales dated this business month / unique leads dialled this business month x 100 (vt_dialled_leads)", "target": "the cycle's VT conversion target (convTarget, entered in the VT Upload Station); none on file - shown, not scored", "note": "Out of every 100 leads you dialled this month, how many you sold."},
      {"k": "talk", "label": "Talk Time", "w": 15, "dir": "higher", "window": "sessions", "value": "dialler talk minutes per worked session over your last windowSessions", "target": "the VAS composite's targets.talk", "note": "Your average talk time per worked day."},
      {"k": "attendance", "label": "Attendance", "w": 20, "dir": "higher", "window": "shifts", "value": "actual / employed shifts over your last windowSessions scheduled shifts x 100", "target": "the VAS composite's targets.attendance", "note": "Being here, on time, for the shifts you were scheduled."}
    ],
    "weightsByCycle": [
      { "through": "cycle-2026-11", "version": "vt-2.0", "w": { "fitRate": 40, "targetAch": 20, "qa": 20, "conv": 10, "talk": 5, "attendance": 5 } }
    ],
    "info": ["missed", "missRate", "missBudget", "cancelled", "canRate", "canBudget", "fitDone"],
    "notScored": {
      "gwp": "vt-2.0 (owner 2026-11-26): removed from the score and replaced by Fitment Rate (vt-2.1 from cycle-2026-12, spec 083: Fitment 15) - its 40 is the VAS card's Avg GWP per Sale 25 + Total GWP 15",
      "hrsAhead": "D7-b: scheduler's queue, not the seller's",
      "optins": "not a VAS composite driver",
      "schedulers": "D7-d",
      "missRate": "vt-1.2: removed as a driver - double counting of Fitment Rate (a missed sale is a sale not fitted); shown on the card beside the missed budget, unscored",
      "fittedVsTarget": "vt-1.2: removed as a driver - target x working days x fitment budget re-scores Target Achievement x Fitment Rate; fitments done shown on the card, unscored",
      "cancellations": "R7: shown beside the cancellation budget, never scored; a cancelled sale is still a sale and is not fitted, so it lowers Fitment Rate"
    },
    "bands": [{"label": "Elite", "min": 90}, {"label": "Strong", "min": 80}, {"label": "On track", "min": 70}, {"label": "Building", "min": 60}, {"label": "Needs support", "min": 0}]
  },
  "budgetFallback": "latest earlier cycle; the card names the cycle used",
  "channels": {
    "keys": ["lead_gen","referral","predictive","other"],
    "labels": {"lead_gen":"Lead Gen","referral":"Referral","predictive":"Predictive","other":"Other"},
    "salesReviewLabels": {"lead_gen":"Digital","referral":"Referrals","predictive":"Predictive","other":"Other"},
    "campaignMap": {
      "Revx": "lead_gen",
      "Tracking Empire": "lead_gen",
      "Jag": "lead_gen",
      "Afrilead": "lead_gen",
      "Referral Agent": "referral",
      "Predictive": "predictive",
      "Black Birch Projects": "other"
    },
    "unmapped": "other",
    "blankCampaign": "blank, never Other",
    "rollups": {"panimax":{"label":"Panimax","members":["referral","predictive"],"neverDoubleCounted":true}},
    "dimension": "lead source (leadAgg / lead groups), NOT the agent's sub-campaign (subAgg)"
  },
  "views": {
    "default": "cycle",
    "list": [
      {
        "k": "cycle",
        "label": "Cycle view (current + fitted rollovers)",
        "words": "Sales dated in the cycle, plus earlier sales only where they were fitted",
        "dateRule": "date >= cycle.from AND date <= cycle.to",
        "preCycle": {"include":true,"onlyStatus":"fitted"},
        "openOutcomesInCycleOnly": true
      },
      {
        "k": "current",
        "label": "Current cycle sales only",
        "words": "Sales dated in the cycle",
        "dateRule": "date >= cycle.from AND date <= cycle.to",
        "preCycle": {"include":false,"onlyStatus":null},
        "openOutcomesInCycleOnly": true
      },
      {
        "k": "rollovers",
        "label": "Rollovers only",
        "words": "Sales dated before the cycle start",
        "dateRule": "date < cycle.from",
        "preCycle": {"include":true,"onlyStatus":null},
        "openOutcomesInCycleOnly": false
      },
      {"k":"all","label":"All data","words":"All sales to date","dateRule":"date is a real date","preCycle":{"include":true,"onlyStatus":null},"openOutcomesInCycleOnly":false}
    ],
    "alwaysAllBookings": ["leadTime","upcomingFitments"],
    "rollover": {
      "isRollover": "date < cycle.from",
      "fittedCountsInCycle": true,
      "openToAction": ["scheduled","cancelled","missed"],
      "openNeverCountsAsNewCycleSale": true,
      "preCycleWeeksAreFittedOnly": "in cycle view a pre-cycle week's fitted share reads 100 % by construction and must be labelled so nobody reads it as a real week"
    }
  },
  "cycleBudget": {
    "cycle-2026-11": {
      "headcount": 6,
      "sales": {"lead_gen":2066,"referral":179,"predictive":785,"total":3030},
      "fitments": {"lead_gen":1653,"referral":143,"predictive":628,"total":2424},
      "fitmentRate": {"*":0.8},
      "cancelledPct": {"*":0.05},
      "missedPct": {"*":0.05},
      "scheduledPct": {"*":0.1},
      "dialingDays": 22,
      "salesBudgetIsTheOnlyBudget": true,
      "cells": {
        "headcount": "Sales Review B50 (actual C50 = 6 distinct schedulers)",
        "sales": "Sales Review B51 total 3030 = SUM(B52:B54); B52 Digital 2066, B54 Panimax = B55+B56, B55 Referrals 179, B56 Predictive 785",
        "fitments": "Sales Review B57 total 2424 = SUM(B58:B60); B58 Digital 1653, B61 Referrals 143, B62 Predictive 628",
        "fitmentRate": "Sales Review B63 total 0.8 — flat 80 % on every channel (B64 Digital, B66 Panimax, B67 Referrals, B68 Predictive)",
        "cancelledPct": "Sales Review B81 total 0.05 (B82/B84/B85/B86 0.05); the count budgets B76 = 0.05*B52, B79 = 0.05*B55, B80 = 0.05*B56",
        "missedPct": "Sales Review B70 = 0.05*B52, B73 = 0.05*B55, B74 = 0.05*B56",
        "scheduledPct": "Sales Review B88 = 0.1*B52, B91 = 0.1*B55, B92 = 0.1*B56",
        "dialingDays": "Sales Review B49 = NETWORKDAYS(K5,K6,K9:K14) = 22 for 26 Oct - 25 Nov 2026 with 4 Nov a holiday"
      }
    },
    "fallback": "latest earlier cycle; the panel names the cycle used, exactly as budgetFallback does for the rating"
  },
  "dashboardHrsShare": {
    "h24": 0.75,
    "h48": 0.1,
    "h72": 0.05,
    "h72pIn": 0.05,
    "h72pOut": 0.05,
    "base": "the channel's scheduled target = scheduledPct x that channel's sales budget",
    "notTheRatingShare": "budgets[cycle].hrsShare (h24 0.8, h48 0.1, h72 0.05, h72p 0.05) comes from Sales_Review_YTD 2026.xlsx and stays unchanged. Neither share is scored (rating.notScored.hrsAhead).",
    "structuralZero": "h72pIn is unreachable in the last three days of a cycle — its rule is '3+ days ahead AND on or before the cycle end', so from the 23rd nothing can land in it. It is 0 on the owner's file for that reason, and its 5 % share cannot be hit. Open question Q4.",
    "cells": {"h24":"Sales Review B94 = 0.75*B88","h48":"B100 = 0.1*B88","h72":"B106 = 0.05*B88","h72pIn":"B112 = 0.05*B88","h72pOut":"B118 = 0.05*B88"}
  },
  "forecast": {
    "method": "straight_line_pace",
    "formula": "actual / elapsedDialingDays * totalDialingDays",
    "totalDialingDays": "workingDaysBetween(cycle.from, cycle.to)",
    "elapsedDialingDays": "workingDaysBetween(cycle.from, dataThrough)",
    "dataThrough": "MIN(cycle.to, latest sale date in the book)",
    "holidays": "periods.extraHolidays + saHolidaysFor(year) — the rule book's list, which already holds 2026-11-04 and already equals MTD_RULES.extraHolidays",
    "appliesTo": ["sales","fitments"],
    "notAppliedTo": ["missed","cancelled","scheduled","leadTimeBuckets"],
    "label": "straight-line pace, not a prediction",
    "cells": {
      "formula": "Sales Review F51 / F57 = IFERROR(C51/$C$49*$B$49,'')",
      "totalDialingDays": "Sales Review B49",
      "elapsedDialingDays": "Sales Review C49",
      "dataThrough": "Sales Review K7 = MIN(K6, MAX(col B))",
      "holidays": "Sales Review K9:K14 (K9 = 2026-11-04, K10:K14 blank)"
    }
  },
  "integrity": [
    {
      "k": "k17",
      "label": "Outcomes = total sales",
      "formula": "fitted + scheduled + missed + cancelled == sales",
      "okWords": "Fitted, scheduled, missed and cancelled add up to total sales",
      "checkWords": "{got} outcomes against {expected} sales - a difference of {diff}",
      "cell": "Sales Review K17 = IF(SUM(B43:E43)=F43,'OK','CHECK')"
    },
    {
      "k": "k18",
      "label": "Lead-time buckets = scheduled",
      "formula": "h24 + h48 + h72 + h72pIn + h72pOut == scheduled",
      "okWords": "The five lead-time buckets add up to the scheduled pipeline",
      "checkWords": "{got} in buckets against {expected} scheduled - a difference of {diff}; look for a scheduled case with no appointment date",
      "cell": "Sales Review K18 = IF(C93+C99+C105+C111+C117=C87,'OK','CHECK')"
    },
    {
      "k": "schedulerName",
      "label": "Every sale has a scheduler",
      "formula": "sum of per-scheduler sales == sales in view",
      "okWords": "Reconciles to total sales in view",
      "checkWords": "Check: {diff} sales in view have no scheduler name",
      "cell": "Agent & Scheduler Summary E36"
    }
  ],
  "insights": {
    "templates": [
      {
        "id": "conversion",
        "requires": ["sales","fitted","scheduled"],
        "text": "Conversion: {fitRate} of {sales} sales in view are fitted, and a further {scheduled} ({schedRate}) are booked.",
        "cell": "Exco Summary B11"
      },
      {
        "id": "leakage",
        "requires": ["cancelled","missed","sales"],
        "text": "Leakage: {leak} sales ({leakRate}) were cancelled or missed, representing R{leakGwp} of GWP.",
        "cell": "Exco Summary B12"
      },
      {
        "id": "bestCampaign",
        "requires": ["campaigns"],
        "minSales": 20,
        "text": "Campaigns with {minSales}+ sales: best fitted rate {best} ({bestRate}), lowest {worst} ({worstRate}).",
        "cell": "Exco Summary B13"
      },
      {
        "id": "rollovers",
        "requires": ["rollovers"],
        "text": "Rollovers (sold before {cycleFrom}): {total} in total; {fitted} fitted and counted in this cycle, {open} still open - {scheduled} scheduled, {rebook} to rebook.",
        "cell": "Exco Summary B14"
      }
    ],
    "rules": {
      "computedOnly": "no insight may be hand-written; each names the figure and the cell it came from",
      "omitWhenAbsent": "a template whose requires[] are not all present is omitted, never padded with a zero",
      "minSalesApplies": "a template with minSales is omitted when no member clears it"
    }
  },
  "disagree": {
    "resultApplied": false,
    "words": "The Schedulers Data Result is typed by hand. It places a sale no daily file has decided (Scheduled, Missed or Cancelled). A typed Fitted, or a Result against a case that BI Active or BI Inactive decided, is compared, counted by direction and never applied. Every count here is a count with words, never a hidden adjustment.",
    "carried": {
      "handCredits": 11,
      "leadSourceRelabelledShare": "6.6 %",
      "words": "Carried forward from the 071 floor guide: 11 sales the hand report credits to someone other than the Salesforce Created By, and about 6.6 % of rows whose lead source the hand report relabels. The engine keeps Salesforce as the system of record for both."
    }
  },
  "budgets": {
    "cycle-2026-11": {
      "spd": {"digital":{"*":6.5},"referral":{"*":3},"predictive":{"Exp":2,"M2":1.5,"M1":1}},
      "fitment": {"digital":{"*":0.85},"referral":{"*":0.85},"predictive":{"*":0.8,"Exp":0.8,"M2":0.75,"M1":0.7},"floor":0.8},
      "missed": {"*":0.05},
      "cancelled": {"*":0.05},
      "hrsShare": {"h24":0.8,"h48":0.1,"h72":0.05,"h72p":0.05},
      "avgGwpShownNotScored": {"digital":166,"referral":199,"predictive":169}
    }
  },
  "today": {
    "tlHelp": {"sessionsBelow": 3, "ofLast": 5, "paceMultiple": 1.5, "alwaysOnFocus": ["qa"], "onFocus": ["fitRate", "conv", "talk"]},
    "tiles": ["targetAch", "fitted", "fitRate", "avgPremium", "qa", "attendance"],
    "schedTiles": ["scheduled", "schedFitted", "schedFitRate", "schedCanRate", "qa", "talk", "attendance"],
    "binaryFloor": ["avgPremium"],
    "topics": {"fitRate": "Explain what to say", "targetAch": "Review my call", "qa": "Explain my quality result", "conv": "Explain what to say", "talk": "Review my call", "attendance": "Something else", "fitted": "Review my call", "avgPremium": "Explain the product", "scheduled": "Something else", "schedFitRate": "Explain what to say"},
    "actions": {
      "fitRate": "Confirm the fitment date and that the customer will be there on every sale before you close — a sale only counts here once the unit is fitted.",
      "targetAch": "Every session at your daily target from here keeps the month on track — plan each shift around that number.",
      "qa": "One clean week of calls moves this — ask for your last evaluated call to be reviewed with you.",
      "conv": "A stronger close on the leads you already reach is what moves this — treat every dialled lead as a sale to win.",
      "talk": "More time talking to customers feeds every other number — keep the dialler moving between calls.",
      "attendance": "Every day on the floor protects the rest of your card — tell your team leader early if something is keeping you away.",
      "scheduled": "Every booking counts toward your bracket — keep the dialler moving and book every customer who is ready to fit.",
      "schedFitRate": "Confirm the fitment date, time and address with the customer on every booking — 80 % of your bookings fitted pays your commission again.",
      "fitted": "A sale only counts here once the unit is fitted — confirm the fitment date and that the customer will be there on every sale you close.",
      "avgPremium": "Sell the full product on every call — an average premium under the floor takes a fifth off your whole commission, not just one sale."
    }
  },
  "commission": { "projection": "workbook-spd", "spdDays": "worked" },
  "position": { "basis": "fitDone", "sellersOnly": true, "ties": "competition", "trendBand": 0.07 }
};
/* @vt-rules end */

/* @vt-comm start — the COMMISSION model, generated from the workbook; verify-comm-model.mjs §8 fails on a cent of drift */
/* VT COMMISSION MODEL (owner 2026-12-01: "I gave you the comms for VT and Vas, all you need to do is update the vas
   calculator and build the Vt calc with that comms structure" · "remember both calc are for agent analytics").
 *
 * This is a SEPARATE DOCUMENT from VT_RULES above, with its own review cycle, exactly as COMM_RULES sits beside
 * MTD_RULES on the VAS side. It is generated by tools/gen-comm-model.mjs from
 * reference/docs/Matrix VT Comm Model_December26.xlsx and NEVER retyped;
 * nicks_code/diagnostics/verify-comm-model.mjs §8 reproduces every row off the workbook's own cells.
 *
 * Its fitment % is the COMMISSION model's assumption and is NOT the scoring budget in VT_RULES — the two documents
 * genuinely disagree on Referral (0.80 here, 0.85 there) and Predictive M2 (0.80 here, 0.75 there). Never "fix" one
 * to match the other; the suite asserts both.
 *
 * Each row keeps the sheet's column A, `spd` (sales a day), beside its fitments (spec 080): the workbook projects
 * from SALES, so the calculator does too — fitments done lag the sale by the install queue and pacing them showed
 * R0 to agents the sheet pays.
 *
 * THE BRACKET KEY IS FITMENTS, not a premium — the whole structural difference from VAS. The workbook derives
 *   FPD = SPD × fitment %   and   Fitments = FPD × DD
 * as live formulas, while Comm is a pasted value, so a bracket is READ as {fitments, comm} and never recomputed.
 * Because commCalc() is unit-agnostic arithmetic (a quantity → a bracket → pro-rata on that bracket's rate), the VT
 * calculator feeds it fitments as the quantity and the fitment % as the per-sale quantity, and so reuses the maths
 * already proven byte-equal to the Vercel app rather than growing a second copy of it.
 *
 * The three modifiers all read "based on total comm earnings", so they SUM and do not compound:
 *     final = comm × (1 + optIn + referral + premiumFloor)
 * Worst case +10 % − 20 % − 20 % = × 0.70 (compounding would give × 0.704; the sheet's wording is the authority).
 * The opt-in table is written "< 70%" then "71% - 85%", leaving 70–71 % in no band at all: the penalty applies
 * strictly UNDER 70 % and 70–85 % takes the +5 % band, as the VAS and Motor Warranty premium floors are also worded
 * "under". Digital_Exp has NO premium-floor cell on its sheet, so Digital carries no floor — that one is derived from
 * an OMISSION, which is why it is asserted by the suite and named on the agent's card rather than quietly applied. */
var VT_COMM_RULES = {
  version: '2026-12',           // Matrix VT Comm Model_December26.xlsx (reference/docs)
  dd: 20,                       // the dialling days the thresholds were built on (the workbook's DD)
  projection: 'workbook-spd',   // spec 080: projected fitments = SPD x fitment % x DD, as the sheet (VT_RULES.commission)
  fitRate: { VT_PRED_M1: 0.7, VT_PRED_M2: 0.8, VT_PRED_EXP: 0.8, VT_REF_EXP: 0.8, VT_DIGITAL_EXP: 0.85, VT_SCHED: 1 },
  optIn: { label: 'Ins Opt in', penaltyUnder: 0.70, penalty: -0.2,
    plans: ['VT_PRED_M1', 'VT_PRED_M2', 'VT_PRED_EXP', 'VT_REF_EXP', 'VT_DIGITAL_EXP'],
    bands: [{ upTo: 0.85, adj: 0.05 }, { upTo: 0.95, adj: 0.075 }, { upTo: 1, adj: 0.1, open: true }] },
  referral: { label: 'Referral %', penaltyUnder: 0.25, penalty: -0.2, plans: ['VT_REF_EXP', 'VT_DIGITAL_EXP'] },
  premiumFloor: { label: 'Average premium', penaltyUnder: 189, penalty: -0.2,
    plans: ['VT_PRED_M1', 'VT_PRED_M2', 'VT_PRED_EXP', 'VT_REF_EXP'] },
  brackets: {
    VT_PRED_M1: [{ spd: 1.5, fitments: 21, comm: 1499.59 }, { spd: 1.75, fitments: 24.5, comm: 1750 }, { spd: 2, fitments: 28, comm: 2000 },
      { spd: 2.25, fitments: 31.5, comm: 2811.38 }, { spd: 2.5, fitments: 35, comm: 4529.44 }, { spd: 2.75, fitments: 38.5, comm: 5497.8 },
      { spd: 3, fitments: 42, comm: 6372.45 }, { spd: 3.5, fitments: 49, comm: 8090.51 }, { spd: 4, fitments: 56, comm: 9996 }],
    VT_PRED_M2: [{ spd: 1.75, fitments: 28, comm: 1749.3 }, { spd: 2, fitments: 32, comm: 2142 }, { spd: 2.25, fitments: 36, comm: 3213 },
      { spd: 2.5, fitments: 40, comm: 5176.5 }, { spd: 2.75, fitments: 44, comm: 6283.2 }, { spd: 3, fitments: 48, comm: 7282.8 },
      { spd: 3.5, fitments: 56, comm: 9246.3 }, { spd: 4, fitments: 64, comm: 11424 }],
    VT_PRED_EXP: [{ spd: 2, fitments: 32, comm: 2142 }, { spd: 2.25, fitments: 36, comm: 3213 }, { spd: 2.5, fitments: 40, comm: 5176.5 },
      { spd: 2.75, fitments: 44, comm: 6283.2 }, { spd: 3, fitments: 48, comm: 7282.8 }, { spd: 3.5, fitments: 56, comm: 9246.3 },
      { spd: 4, fitments: 64, comm: 11424 }],
    VT_REF_EXP: [{ spd: 2.5, fitments: 40, comm: 2126.25 }, { spd: 2.75, fitments: 44, comm: 3150 }, { spd: 3, fitments: 48, comm: 5024.25 },
      { spd: 3.5, fitments: 56, comm: 6048 }, { spd: 4, fitments: 64, comm: 7497 }, { spd: 4.5, fitments: 72, comm: 9324 },
      { spd: 5, fitments: 80, comm: 12600 }],
    VT_DIGITAL_EXP: [{ spd: 5, fitments: 85, comm: 2500 }, { spd: 6, fitments: 102, comm: 4000 }, { spd: 6.5, fitments: 110.5, comm: 5500 },
      { spd: 7, fitments: 119, comm: 6750 }, { spd: 7.5, fitments: 127.5, comm: 8000 }, { spd: 8, fitments: 136, comm: 9500 },
      { spd: 9, fitments: 153, comm: 11250 }],
    /* spec 080: the Scheduling sheet keys on CASES SCHEDULED a month (G = F × D2); one scheduled case per "sale" */
    VT_SCHED: [{ spd: 18, fitments: 360, comm: 500 }, { spd: 20, fitments: 400, comm: 750 }, { spd: 23, fitments: 460, comm: 1000 },
      { spd: 25, fitments: 500, comm: 1250 }, { spd: 27, fitments: 540, comm: 1500 }]
  },
  /* SCHEDULING (spec 080, owner 2026-12-08: "use the VT comms structure I gave you, and build the calculator out exactly
     like that for vehicle tracking") — Matrix VT Scheduling Comm Model_November26.xlsx, the latest Scheduling workbook;
     December has none, so November's rolls (the VAS precedent). Col I "Comm - 80% + Fitment Rate" equals col H on every
     row, so the bonus is a +100 % modifier when the fitment rate on the scheduler's own scheduled cases is 80 % or more.
     No opt-in, referral or premium floor on this sheet. The Senior Scheduler prizes rank the Scheduling agents. */
  sched: {
    plan: 'VT_SCHED', source: 'Matrix VT Scheduling Comm Model_November26.xlsx', dd: 20,
    brackets: [{ perDay: 18, scheduled: 360, comm: 500, bonus: 500 }, { perDay: 20, scheduled: 400, comm: 750, bonus: 750 },
      { perDay: 23, scheduled: 460, comm: 1000, bonus: 1000 }, { perDay: 25, scheduled: 500, comm: 1250, bonus: 1250 },
      { perDay: 27, scheduled: 540, comm: 1500, bonus: 1500 }],
    bonus: { label: 'Fitment rate 80%+ on your scheduled cases', atLeast: 0.8, adj: 1 },
    prizes: [{ k: 'fitRate', label: 'Highest Fitment Rate over 80%', first: 1250, second: 1000, atLeast: 0.8 },
      { k: 'fitted', label: 'Highest Fitments Schedules', first: 1250, second: 1000 },
      { k: 'canRate', label: 'Lowest Cancellation %', first: 1000, second: 750, lower: true }]
  }
};
/* @vt-comm end */

/* WHICH COMMISSION PLAN AN AGENT IS ON: the sub-campaign decides the sheet, and Predictive alone is split by tenure
   (Referrals and Digital have one Exp sheet each, whatever the tenure). Scheduling has NO December workbook, so it
   maps to no plan and its agents are told so rather than priced on someone else's sheet.
   Spec 080 (2026-12-08): Scheduling now has its own sheet (VT_SCHED, the Scheduling workbook) — see VT_COMM_RULES.sched. */
/* A PAID CYCLE MUST NEVER RE-PRICE. December 2026 is VT commission's first month, so there is nothing to pin yet,
   but the hook exists from day one: when a later workbook lands, the model in force stays here under its own cycle
   key and VT_COMM_RULES becomes the new one — exactly as COMM_RULES_BY_MONTH does on the VAS side. Keys are VT
   BUSINESS cycles (26th → 25th, named for the month they end in), the same keys as the digest's period. */
var VT_COMM_BY_CYCLE = {};
function vtCommFor(cycleKey) { return VT_COMM_BY_CYCLE[cycleKey] || VT_COMM_RULES; }

function vtCommPlan(sub, tenure) {
  var s = String(sub || '').toLowerCase(), t = String(tenure || '');
  if (s === 'digital') return 'VT_DIGITAL_EXP';
  if (s === 'referral') return 'VT_REF_EXP';
  if (s === 'scheduling') return 'VT_SCHED';                   // spec 080: the Scheduling workbook
  if (s !== 'predictive') return null;                        // scheduling, or no sub-campaign on the Agent List
  return t === 'M1' ? 'VT_PRED_M1' : t === 'M2' ? 'VT_PRED_M2' : 'VT_PRED_EXP';
}

/* @mirror:sa-holidays start — identical in nicks_code/index.html and agent/index.html; verify-public-holidays.mjs fails on any difference */
/* SA PUBLIC HOLIDAYS, COMPUTED (Public Holidays Act 36 of 1994): the ten fixed dates, Good
   Friday and Family Day from the Gregorian Easter algorithm (Meeus/Jones/Butcher), and a
   holiday that falls on a Sunday observed on the Monday. Returns the OBSERVED dates for the
   year as 'YYYY-MM-DD' strings — the table this replaces had to be extended every December
   and would have silently gone blank in a January. One-off holidays the Act does not list
   (an election day) are added by the caller from the rule book, never here. */
function saHolidaysFor(year){
  var y=+year, a=y%19, b=Math.floor(y/100), c=y%100, d=Math.floor(b/4), e=b%4, f=Math.floor((b+8)/25),
      g=Math.floor((b-f+1)/3), h=(19*a+b-d-g+15)%30, i=Math.floor(c/4), k=c%4, l=(32+2*e+2*i-h-k)%7,
      m=Math.floor((a+11*h+22*l)/451), em=Math.floor((h+l-7*m+114)/31), ed=((h+l-7*m+114)%31)+1;
  var easter=Date.UTC(y,em-1,ed), DAY=864e5;
  var iso=function(t){ return new Date(t).toISOString().slice(0,10); };
  var days=[Date.UTC(y,0,1),Date.UTC(y,2,21),easter-2*DAY,easter+DAY,Date.UTC(y,3,27),Date.UTC(y,4,1),
            Date.UTC(y,5,16),Date.UTC(y,7,9),Date.UTC(y,8,24),Date.UTC(y,11,16),Date.UTC(y,11,25),Date.UTC(y,11,26)];
  var out=[]; for(var n=0;n<days.length;n++){ var t=days[n]; if(new Date(t).getUTCDay()===0) t+=DAY; out.push(iso(t)); }
  return out;
}
/* @mirror:sa-holidays end */

var R = VT_RULES, DAY = 864e5, EXCEL_EPOCH = 25569;
/* THE SCORE IS THE VAS CARD'S OWN FUNCTION (spec 074): CompositeCore — inline in PULSE ahead of this file, require()d in
   Node. A VT and a VAS agent with the same inputs can never be scored two ways. */
var CC = (typeof CompositeCore !== 'undefined' && CompositeCore) || (typeof require === 'function' ? require('./composite-core.js') : null);

/* ---------------------------------------------------------------- small helpers ---- */
function iso(t) { return new Date(t).toISOString().slice(0, 10); }
function addDays(d, n) { return iso(Date.parse(d + 'T00:00:00Z') + n * DAY); }
function dayDiff(a, b) { return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY); }
function dow(d) { return new Date(d + 'T00:00:00Z').getUTCDay(); }
function maxD() { var m = null; for (var i = 0; i < arguments.length; i++) if (arguments[i] && (!m || arguments[i] > m)) m = arguments[i]; return m; }
function minD() { var m = null; for (var i = 0; i < arguments.length; i++) if (arguments[i] && (!m || arguments[i] < m)) m = arguments[i]; return m; }
function round(x, dp) { var f = Math.pow(10, dp); return Math.round(x * f) / f; }
function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
function copy(o) { var r = {}; for (var k in o) r[k] = Array.isArray(o[k]) ? o[k].slice() : o[k]; return r; }
function sortedKeys(o) { return Object.keys(o).sort(); }
function serialToISO(n) { return (typeof n === 'number' && isFinite(n) && n > 0) ? iso((Math.floor(n) - EXCEL_EPOCH) * DAY) : null; }
function cnKey(v) { var s = String(v == null ? '' : v).trim(); return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : ''; }
var ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function colIndex(letters) { var n = 0; for (var i = 0; i < letters.length; i++) n = n * ALPHA.length + ALPHA.indexOf(letters[i]) + 1; return n - 1; }
function normCB(v) { var m = String(v == null ? '' : v).trim().match(/^cb\s*-?\s*0*(\d+)$/i); return m ? 'CB' + m[1] : null; }
function union(a, b) { var s = {}; (a || []).concat(b || []).forEach(function (x) { if (x) s[x] = 1; }); return Object.keys(s).sort(); }

/* ---------------------------------------------------------------- periods ---- */
function cycleOf(d) {
  var y = +d.slice(0, 4), m = +d.slice(5, 7), day = +d.slice(8, 10), S = R.periods.periodStartDay;
  if (day >= S) { m += 1; if (m > 12) { m = 1; y += 1; } }
  return cycleByKey('cycle-' + y + '-' + String(m).padStart(2, '0'));
}
function cycleByKey(key) {
  var y = +key.slice(6, 10), m = +key.slice(11, 13), S = R.periods.periodStartDay;
  var from = iso(Date.UTC(y, m - 2, S)), to = iso(Date.UTC(y, m - 1, S - 1));
  return { key: key, from: from, to: to };
}
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function short(d) { return (+d.slice(8, 10)) + ' ' + MON[+d.slice(5, 7) - 1]; }
function mondayOf(d) { return addDays(d, -((dow(d) + 6) % 7)); }
/* Weeks run Monday–Saturday; a Sunday joins the week of the Monday before; clipped to the cycle. */
function weekKeyOf(d, cyc) { return maxD(mondayOf(d), cyc.from); }
function weeksOf(cyc) {
  var out = [], d = cyc.from;
  while (d <= cyc.to) {
    var from = d, sun = addDays(mondayOf(d), 6), to = minD(sun, cyc.to), sat = minD(addDays(mondayOf(d), 5), cyc.to);
    out.push({ k: from, from: from, to: to, label: short(from) + ' – ' + short(sat < from ? from : sat) });
    d = addDays(to, 1);
  }
  return out;
}
var _HOL = {};
function defaultDataOnly(d) {
  var y = d.slice(0, 4), set = _HOL[y] || (_HOL[y] = saHolidaysFor(+y));
  return dow(d) === 6 || set.indexOf(d) > -1 || (R.periods.extraHolidays || []).indexOf(d) > -1;
}
/* A working day is Mon–Fri and not a data-only day. PULSE hands its own dataOnlyDay in, so the VT
   calendar is the VAS calendar; Node uses the same computed calendar + the rule book's one-offs. */
function isWorkingDay(d, isDataOnlyDay) { var w = dow(d); return w > 0 && w < 6 && !(isDataOnlyDay || defaultDataOnly)(d); }
function workingDaysBetween(a, b, isDataOnlyDay) { var n = 0; for (var d = a; a && b && d <= b; d = addDays(d, 1)) if (isWorkingDay(d, isDataOnlyDay)) n++; return n; }
function hrsAsAt(extractOn) { return addDays(extractOn, R.periods.hrsAheadAsAtOffsetDays); }
/* THE LEAD-TIME BUCKET (072 D5/D6, rule book periods.leadTimeBuckets). Five buckets ahead plus Past
   due: 24 / 48 / 72 are exact day offsets from the FROZEN as-at (never a clock), and a booking three
   or more days out splits on the cycle end — `72+ in cycle` on or before it, `72+ out cycle` after.
   `cycleTo` is the cycle end from periods.cycleByKey (FR-032), never the workbook's TODAY() expression;
   every caller in this file passes it. Omitted, it falls back to the cycle the as-at date sits in,
   which is a safety net and not the contract — a caller that knows its cycle must say so. */
function hrsBucket(apptOn, asAt, cycleTo) {
  if (!apptOn || !asAt) return null;
  var diff = dayDiff(apptOn, asAt), B = R.periods.leadTimeBuckets, end = cycleTo || cycleOf(asAt).to;
  for (var i = 0; i < B.length; i++) {
    var b = B[i];
    if (b.days != null && diff === b.days) return b.k;
    if (b.minDays != null && diff >= b.minDays) {
      if (!b.cutoff) return b.k;
      if (b.cutoffOp === '>' ? apptOn > end : apptOn <= end) return b.k;
      continue;
    }
    if (b.maxDays != null && diff <= b.maxDays) return b.k;
  }
  return null;
}
var periods = { cycleOf: cycleOf, cycleByKey: cycleByKey, weeksOf: weeksOf, weekKeyOf: weekKeyOf, isWorkingDay: isWorkingDay,
  workingDaysBetween: workingDaysBetween, hrsAsAt: hrsAsAt, hrsBucket: hrsBucket, addDays: addDays };

/* ---------------------------------------------------------------- detection + parse ---- */
/* Header names expected at each position the rule book reads (the files repeat Contract Status,
   Charge Amount and Unit Type, so BI is read by POSITION and each position is checked by name). */
var BI_NAMES = { caseNumber: 'case number', unitType: 'unit type', bundle: 'product bundle', chargeEx: 'charge amount', chargeCheck: 'charge amount',
  installedOn: 'installation date', contractCreatedOn: 'contract create date', createdBy: 'created by', sourcePartner: 'source partner' };
/* R4 (derived-cancellation fix): the two contract columns are OPTIONAL — read by position when the header there is the
   expected name, else by the first header of that name, else absent (no deactivation is ever inferred from a missing column). */
var BI_OPTIONAL = { contractStatus: 'contract status', deactivateOn: 'contract deactivate date' };
function optIndex(H, f) { var i = colIndex(R.columns.bi[f]); return H[i] === BI_OPTIONAL[f] ? i : H.indexOf(BI_OPTIONAL[f]); }
var SM_NAMES = { caseNumber: 'case number', productType: 'product type', attempt: 'status', bundle: 'bundle name', apptOn: 'fitment date',
  createdBy: 'created by', outcome: 'missedandscheduledfitment', sourcePartner: 'opportunity source partner' };

function detect(header, sheetName) {
  var h = (header || []).map(norm), has = function (list) { return list.every(function (x) { return h.indexOf(x) > -1; }); };
  var D = R.detection;
  if (has(D.vtBiFitted.requireHeaders)) return 'vtBiFitted';
  if (has(D.vtSchedMissed.requireHeaders)) return 'vtSchedMissed';
  if (has(D.vtSchedulers.requireHeaders) && (!sheetName || norm(sheetName) === norm(D.vtSchedulers.sheetName))) return 'vtSchedulers';
  return null;
}
/* THE BI HEADER IS SHARED (rule book vt-1.3, incident 2026-11-24): the VAS "BI Active" export and the Vehicle Tracking
   "BI Active Fitted" export have the same columns, so detect() saying vtBiFitted only means "one of the two". The
   uploader's slot decides, and the file NAME (detection.vtBiFitted.nameHint) is the fallback — this is that one test. */
function isBiFittedName(fileName) { return new RegExp(R.detection.vtBiFitted.nameHint, "i").test(String(fileName || "")); }
/* Extract date from the ddmmyy in the file name; else the caller's "today (SAST)", flagged. */
function extractDate(fileName, todaySAST) {
  var F = R.detection.filenameDate, m = String(fileName || '').match(new RegExp(F.pattern));
  if (m) {
    var d = +m[1], mo = +m[2], y = F.century + (+m[3]), t = Date.UTC(y, mo - 1, d);
    if (mo >= 1 && mo <= 12 && new Date(t).getUTCDate() === d) return { date: iso(t), assumed: false };
  }
  return { date: todaySAST || null, assumed: true };
}
/* THE FILE'S DAY (spec 087 R7). The ddmmyy in the name; else the newest day INSIDE the file (parsed.through), trusted only
   when it is not after the day the file was saved and is in the same business month; else the saved day; else today.
   A download carries no date in its name and may be loaded a week later: its contents know the day, the computer does not. */
function fileDay(fileName, through, todaySAST, savedOn) {
  var x = extractDate(fileName, null), base = savedOn || todaySAST;
  if (x.date) return { date: x.date, assumed: false, from: 'name' };
  if (through && base && through <= base && cycleOf(through).key === cycleOf(base).key) return { date: through, assumed: true, from: 'contents' };
  return { date: base || null, assumed: true, from: savedOn ? 'saved' : 'today' };
}
function footer(cell, pattern) { return typeof cell === 'string' && new RegExp(pattern, 'i').test(cell.trim()); }
function blankRow(r) { return !r || r.every(function (v) { return v == null || v === ''; }); }
function dateCell(v, warn, what) { if (v == null || v === '') return null; if (typeof v === 'number') return serialToISO(v); warn(what + ' is text, not a date serial: ignored'); return null; }
function serialDay(v) { return typeof v === 'number' ? serialToISO(v) : null; }
function strCell(v) { var s = v == null ? '' : String(v).trim(); return s || null; }
function makeWarn() { var seen = {}, list = []; return { list: list, add: function (w) { if (!seen[w]) { seen[w] = 1; list.push(w); } } }; }

function parseBi(aoa) {
  var C = R.columns.bi, H = (aoa[0] || []).map(norm), idx = {}, missing = [];
  Object.keys(BI_NAMES).forEach(function (f) { var i = colIndex(C[f]); idx[f] = i; if (H[i] !== BI_NAMES[f]) missing.push(BI_NAMES[f] + ' (column ' + C[f] + ')'); });
  var out = { kind: 'bi', rows: 0, vtLines: 0, skippedFooter: 0, skippedBlank: 0, missing: missing, cases: {}, warnings: [], from: null, through: null };
  if (missing.length) return out;
  var W = makeWarn(), VT = R.vtUnitTypes, foot = R.detection.vtBiFitted.footerPattern, D = R.status.cancellation.deactivated;
  (R.columns.biOptional || []).forEach(function (f) { idx[f] = optIndex(H, f); });
  out.deactivated = 0;
  for (var n = 1; n < aoa.length; n++) {
    var r = aoa[n]; if (blankRow(r)) continue;
    if (footer(r[0], foot)) { out.skippedFooter++; continue; }
    out.rows++; var made = serialDay(r[idx.contractCreatedOn]); out.through = maxD(out.through, made); out.from = minD(out.from, made);
    var cn = cnKey(r[idx.caseNumber]); if (!cn) { out.skippedBlank++; continue; }
    var unit = strCell(r[idx.unitType]); if (VT.indexOf(unit) < 0) continue;
    out.vtLines++;
    var x = +r[idx.chargeEx] || 0, chk = +r[idx.chargeCheck] || 0;
    if (Math.abs(x - chk) > 0.005) W.add('Charge Amount X differs from AD on a VT line: X used');
    var inst = dateCell(r[idx.installedOn], W.add, 'Installation Date'), con = dateCell(r[idx.contractCreatedOn], W.add, 'Contract Create Date');
    var c = out.cases[cn] || (out.cases[cn] = { products: [], bundle: null, chargeEx: 0, fittedOn: null, seller: null, partner: null, deactivated: false, deactivatedOn: null });
    /* a VT line deactivated (R4): a Deactivate Date, or a Contract Status that is not blank and not Active. The status text
       itself never leaves this function; only the flag and the date do. */
    var dOn = idx.deactivateOn > -1 ? dateCell(r[idx.deactivateOn], W.add, 'Contract Deactivate Date') : null;
    var cst = idx.contractStatus > -1 ? strCell(r[idx.contractStatus]) : null;
    var hasD = idx.deactivateOn > -1 && r[idx.deactivateOn] != null && r[idx.deactivateOn] !== '';
    if (hasD || (cst && cst !== D.activeStatus)) { if (!c.deactivated) out.deactivated++; c.deactivated = true; c.deactivatedOn = minD(c.deactivatedOn, dOn); }
    c.products = union(c.products, [unit]);
    c.bundle = c.bundle || strCell(r[idx.bundle]);
    c.chargeEx = round(c.chargeEx + x, 2);
    c.fittedOn = maxD(c.fittedOn, inst || con);
    c.seller = c.seller || normSeller(r[idx.createdBy]) || null;
    c.partner = c.partner || strCell(r[idx.sourcePartner]);
  }
  out.warnings = W.list;
  return out;
}
function byName(H, names) { var idx = {}, missing = []; Object.keys(names).forEach(function (f) { var i = H.indexOf(names[f]); idx[f] = i; if (i < 0) missing.push(names[f]); }); return { idx: idx, missing: missing }; }
/* BI ACTIVE OR BI INACTIVE (spec 087 R2). The two exports have the same columns, so the Contract Status COLUMN decides:
   'inactive' when rows state a status and none is Active; 'active' for everything else that has rows (an Active file with
   an inactive row stays BI Active, which already reads deactivations). No row at all: the filter line Power BI prints
   under the export says which; with neither there is nothing to go on → null. */
function biFileKind(aoa) {
  var D = R.detection.vtBiInactive, H = ((aoa && aoa[0]) || []).map(norm), at = H.indexOf(D.statusColumn), on = 0, off = 0, rows = 0, says = false;
  for (var n = 1; n < (aoa || []).length; n++) {
    var r = aoa[n]; if (blankRow(r)) continue;
    if (footer(r[0], R.detection.vtBiFitted.footerPattern)) { if (new RegExp(D.emptyFooterPattern, 'i').test(String(r[0]))) says = true; continue; }
    rows++;
    var st = at > -1 ? strCell(r[at]) : null; if (!st) continue;
    if (norm(st) === norm(D.activeStatus)) on++; else off++;
  }
  if (!rows) return says ? 'inactive' : null;
  return off && !on ? 'inactive' : 'active';
}
/* BI INACTIVE (spec 087 R3): which Vehicle Tracking contracts were cancelled, and when. Read BY NAME, because the export
   exists in two layouts one column apart. Only the case number and a day leave this function. No Vehicle Tracking line is
   a normal day. A case with another line still Active in the same file is not a cancellation. */
function parseBiInactive(aoa) {
  var C = R.columns.biInactive, H = ((aoa && aoa[0]) || []).map(norm), out = { kind: 'bi_inactive', rows: 0, vtLines: 0, skippedFooter: 0, skippedBlank: 0,
    missing: [], cases: {}, partlyActive: 0, warnings: [], through: null };
  var col = function (name) { var i = H.indexOf(name); if (i < 0) out.missing.push(name); return i; };
  var cnI = col(C.caseNumber), stI = col(C.contractStatus), deI = col(C.deactivateOn), crI = col(C.contractCreatedOn);
  var opt = {}; Object.keys(C.optional).forEach(function (f) { opt[f] = H.indexOf(C.optional[f]); });   // what a sale never seen before needs (R14)
  var u1 = H.indexOf('unit type'), mk = H.indexOf('marketing type'), unI = u1 > -1 && H.indexOf('unit type', u1 + 1) > -1 ? u1 : mk > -1 ? mk : u1;
  if (unI < 0) out.missing.push('unit type');
  if (out.missing.length) return out;
  var W = makeWarn(), live = {}, active = norm(R.detection.vtBiInactive.activeStatus);
  for (var n = 1; n < aoa.length; n++) {
    var r = aoa[n]; if (blankRow(r)) continue;
    if (footer(r[0], R.detection.vtBiFitted.footerPattern)) { out.skippedFooter++; continue; }
    out.rows++; out.through = maxD(out.through, maxD(serialDay(r[crI]), serialDay(r[deI])));
    var cn = cnKey(r[cnI]); if (!cn) { out.skippedBlank++; continue; }
    if (R.vtUnitTypes.indexOf(strCell(r[unI])) < 0) continue;
    out.vtLines++;
    if (norm(r[stI]) === active) { live[cn] = 1; continue; }
    var d = dateCell(r[deI], W.add, 'Contract Deactivate Date'), c = out.cases[cn] || (out.cases[cn] = { deactivatedOn: null, createdOn: null, products: [], seller: null, partner: null, bundle: null });
    var txt = function (f) { return opt[f] > -1 ? strCell(r[opt[f]]) : null; };
    c.deactivatedOn = minD(c.deactivatedOn, d); c.createdOn = minD(c.createdOn, serialDay(r[crI])); c.products = union(c.products, [strCell(r[unI])]);
    c.seller = c.seller || normSeller(txt('createdBy')) || null; c.partner = c.partner || txt('sourcePartner'); c.bundle = c.bundle || txt('bundle');
  }
  for (var k in live) if (out.cases[k]) { delete out.cases[k]; out.partlyActive++; }
  out.warnings = W.list;
  return out;
}
function parseSm(aoa) {
  var H = (aoa[0] || []).map(norm), b = byName(H, SM_NAMES), idx = b.idx;
  var out = { kind: 'sm', rows: 0, lines: 0, skippedFooter: 0, skippedBlank: 0, missing: b.missing, cases: {}, warnings: [] };
  if (b.missing.length) return out;
  var W = makeWarn(), MAP = R.status.fromSm, PREC = R.status.sameExtractPrecedence, foot = R.detection.vtSchedMissed.footerPattern;
  /* SPEC 081 D1: "Scheduled By" and "Referring Agent" are OPTIONAL columns the Salesforce admin adds to this export.
     Matched by name like every other column; a file without them loads exactly as before and says so in words. */
  var OPT = R.derived.smOptional, oi = { scheduler: H.indexOf(OPT.scheduler), referring: H.indexOf(OPT.referring) };
  out.optional = { scheduler: oi.scheduler > -1, referring: oi.referring > -1 };
  var absent = [oi.scheduler < 0 ? '"Scheduled By"' : null, oi.referring < 0 ? '"Referring Agent"' : null].filter(Boolean);
  if (absent.length) W.add('this Scheduled & Missed file has no ' + absent.join(' or ') + ' column, so the report cannot name ' +
    [oi.scheduler < 0 ? 'the scheduler' : null, oi.referring < 0 ? 'the referring agent' : null].filter(Boolean).join(' or ') +
    ' from it (Spec Kit 081: the Salesforce admin adds ' + (absent.length > 1 ? 'them' : 'it') + ' to the export)');
  for (var n = 1; n < aoa.length; n++) {
    var r = aoa[n]; if (blankRow(r)) continue;
    if (footer(r[0], foot)) { out.skippedFooter++; continue; }
    out.rows++;
    var cn = cnKey(r[idx.caseNumber]); if (!cn) { out.skippedBlank++; continue; }
    var st = MAP[strCell(r[idx.outcome])]; if (!st) { W.add('unknown MissedAndScheduledFitment value: row skipped'); continue; }
    out.lines++;
    var c = out.cases[cn] || (out.cases[cn] = { status: st, apptOn: null, attempt: null, products: [], bundle: null, seller: null, partner: null, scheduler: null, referring: null });
    if (oi.scheduler > -1) c.scheduler = c.scheduler || normSeller(r[oi.scheduler]) || null;
    if (oi.referring > -1) { var rf0 = r[oi.referring]; c.referring = c.referring || (rf0 === 0 || String(rf0 == null ? '' : rf0).trim() === '0' ? null : normSeller(rf0) || null); }
    if (PREC.indexOf(st) < PREC.indexOf(c.status)) c.status = st;
    c.apptOn = maxD(c.apptOn, dateCell(r[idx.apptOn], W.add, 'Fitment Date'));
    c.attempt = c.attempt || strCell(r[idx.attempt]);
    c.products = union(c.products, [strCell(r[idx.productType])]);
    c.bundle = c.bundle || strCell(r[idx.bundle]);
    c.seller = c.seller || normSeller(r[idx.createdBy]) || null;
    c.partner = c.partner || strCell(r[idx.sourcePartner]);
  }
  out.warnings = W.list;
  return out;
}
/* SCHEDULERS DATA (spec 072 D1, U-1 — it replaces the 071 opening book, which took the sale date alone).
   The master VT report's own sheet, read BY POSITION from columns.schedulers with every position checked
   by name, like BI. It is the ONLY source of three facts the daily exports do not carry: the Scheduler (J),
   the GWP (E) and the true sale Date (B). Col G is `Customer Contact` and every unlisted column — the Month,
   the Hrs Ahead and Channel formulas, the three helper columns — is DISCARDED here: nothing but the ten listed
   positions ever leaves this function. `Result` (K) is only read here; merge() decides what it may move (spec 087 R5). */
var SCH_NAMES = { saleDate: 'date', agent: 'agent', saleCount: 'sale count', gwp: 'gwp', caseNumber: 'case number',
  campaignRaw: 'campaign/partner', referringAgent: 'referring agent', scheduler: 'scheduler', result: 'result', apptOn: 'date scheduled' };
/* the newest sale day on the sheet; a day needs SHEET_DAY_ROWS sales, so one mistyped date never dates the file */
var SHEET_DAY_ROWS = 3;
function sheetDay(cases) {
  var by = {}, top = null, solid = null;
  Object.keys(cases).forEach(function (cn) { var d = cases[cn].soldOn; by[d] = (by[d] || 0) + 1; });
  sortedKeys(by).forEach(function (d) { top = d; if (by[d] >= SHEET_DAY_ROWS) solid = d; });
  return solid || top;
}
function parseSchedulers(aoa) {
  var C = R.columns.schedulers, H = (aoa[0] || []).map(norm), idx = {}, missing = [];
  Object.keys(SCH_NAMES).forEach(function (f) { var i = colIndex(C[f]); idx[f] = i; if (H[i] !== SCH_NAMES[f]) missing.push(SCH_NAMES[f] + ' (column ' + C[f] + ')'); });
  var out = { kind: 'schedulers_data', rows: 0, cases: {}, skippedBlank: 0, skippedFooter: 0, missing: missing, duplicates: [], warnings: [], through: null };
  if (missing.length) return out;
  var W = makeWarn(), seen = {}, dup = {}, STV = R.status.values;
  for (var n = 1; n < aoa.length; n++) {
    var r = aoa[n];
    if (blankRow(r)) { out.skippedBlank++; continue; }
    var cn = cnKey(r[idx.caseNumber]), d = dateCell(r[idx.saleDate], W.add, 'Date');
    if (!cn || !d) { out.skippedBlank++; continue; }
    out.rows++;
    if (seen[cn]) { dup[cn] = 1; continue; }
    seen[cn] = 1;
    var g = r[idx.gwp], res = strCell(r[idx.result]), ref = r[idx.referringAgent];
    out.cases[cn] = {
      soldOn: d,
      gwp: g == null || g === '' || !isFinite(+g) ? null : round(+g, 2),
      campaignRaw: strCell(r[idx.campaignRaw]),
      /* F0-19: Referring Agent is the NUMBER 0, not blank, when there is no referrer */
      referring: ref == null || ref === '' || ref === 0 || String(ref).trim() === '0' ? null : normSeller(ref) || null,
      scheduler: normSeller(r[idx.scheduler]) || null,
      agent: normSeller(r[idx.agent]) || null,
      /* F0-20: a blank Date Scheduled reads as serial 0 — serialToISO answers null for it */
      apptOn: dateCell(r[idx.apptOn], W.add, 'Date Scheduled'),
      /* the hand-typed Result, in the engine's own vocabulary where it is one of the four, else as typed */
      result: res ? (STV.indexOf(norm(res)) > -1 ? norm(res) : res) : null,
      saleCount: r[idx.saleCount] == null ? null : +r[idx.saleCount] || 0
    };
    if (out.cases[cn].saleCount != null && out.cases[cn].saleCount !== 1) W.add('a row carries a Sale Count that is not 1: counted as one case (spec A2)');
  }
  out.duplicates = sortedKeys(dup);
  out.through = sheetDay(out.cases);
  /* A2: one row, one case. A repeated case number makes the whole file unusable, so it is refused and named. */
  if (out.duplicates.length) { out.cases = {}; W.add(out.duplicates.length + ' case number(s) appear more than once in this file: ' + out.duplicates.slice(0, 10).join(', ')); }
  out.warnings = W.list;
  return out;
}
/* Fallback roster from the Agent List workbook (VT + TL sheets): for the Node oracle and the
   file:// station. Production reads the roster of record (/api/roster + vt_roster_at, FR-018). */
function parseRoster(vtAoa, tlAoa, asOf) {
  var H = (vtAoa[0] || []).map(norm), b = byName(H, { code: 'employee code', start: 'start date', tl: 'team leader', name: 'agent name',
    campaign: 'campaign', tenure: 'tenure', role: 'job title', sf: 'sales force', target: 'target' });
  if (b.missing.length) return [];
  var T = ((tlAoa && tlAoa[0]) || []).map(norm), tc = T.indexOf('employee code'), tn = T.indexOf('team leader name'), tl = {};
  (tlAoa || []).slice(1).forEach(function (r) { if (r && tc > -1 && tn > -1 && r[tn]) tl[norm(r[tn])] = normCB(r[tc]); });
  var i = b.idx, out = [];
  vtAoa.slice(1).forEach(function (r) {
    var code = r && normCB(r[i.code]), sub = r && subOf(r[i.campaign]); if (!code || !sub) return;
    var t = typeof r[i.target] === 'number' ? r[i.target] : parseFloat(r[i.target]);
    out.push({ code: code, name: strCell(r[i.name]), sf: strCell(r[i.sf]), tl: strCell(r[i.tl]), tlCode: tl[norm(r[i.tl])] || null, sub: sub,
      campaignRaw: strCell(r[i.campaign]), tenure: strCell(r[i.tenure]), role: strCell(r[i.role]), target: t > 0 ? t : null,
      startDate: typeof r[i.start] === 'number' ? serialToISO(r[i.start]) : null, asOf: asOf || null });
  });
  return out;
}

/* ---------------------------------------------------------------- identity, lead source, team ---- */
function normSeller(name) {
  var s = String(name == null ? '' : name).replace(/\s+/g, ' ');
  (R.identity.stripSuffixes || []).forEach(function (suf) {
    var body = suf.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
    s = s.replace(new RegExp('\\s*' + body + '\\s*$', 'i'), '');
  });
  return norm(s);
}
function tokNear(a, b) {
  if (a === b) return true;
  var min = R.identity.nearMinTokenLength;
  if (a.length < min || b.length < min || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    var diff = []; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) { diff.push(i); if (diff.length > 2) return false; }
    if (diff.length <= 1) return true;
    return diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
  }
  var s = a.length < b.length ? a : b, l = a.length < b.length ? b : a, j = 0;
  while (j < s.length && s[j] === l[j]) j++;
  return s.slice(j) === l.slice(j + 1);
}
function nearTokens(a, b) {
  if (a.length !== b.length || a.length < 2) return false;
  var fuzzy = 0; for (var i = 0; i < a.length; i++) { if (a[i] === b[i]) continue; if (!tokNear(a[i], b[i]) || ++fuzzy > 1) return false; }
  return fuzzy === 1;
}
/* exact → alias → one-typo near-spelling → VT-only unique first+last token → unmatched. Every step is
   UNIQUE-OR-NOTHING: two people fitting is nobody (CLAUDE.md 7: flagged, never guessed). */
function resolveSeller(name, roster, aliases, opts) {
  var n = normSeller(name), chain = (opts && opts.chain) || R.identity.chain, tk = n.split(' ').filter(Boolean);
  var people = (roster || []).map(function (r) { return { code: r.code, names: [r.name, r.sf].filter(Boolean).map(normSeller) }; });
  function only(test) { var hit = {}; people.forEach(function (p) { if (p.names.some(test)) hit[p.code] = 1; }); var k = Object.keys(hit); return k.length === 1 ? k[0] : k.length ? false : null; }
  for (var s = 0; n && s < chain.length; s++) {
    var step = chain[s], code = null;
    if (step === 'exact') code = only(function (x) { return x === n; });
    else if (step === 'alias') code = (aliases && aliases[n]) ? normCB(aliases[n]) : null;
    else if (step === 'near') code = only(function (x) { return nearTokens(tk, x.split(' ')); });
    else if (step === 'first_last') code = tk.length < 2 ? null : only(function (x) { var t = x.split(' '); return t.length >= 2 && t[0] === tk[0] && t[t.length - 1] === tk[tk.length - 1]; });
    if (code === false) return { code: null, method: 'unmatched', name: n };
    if (code) return { code: code, method: step, name: n };
  }
  return { code: null, method: 'unmatched', name: n };
}
function leadSourceOf(partner, sellerSub) {
  var L = R.leadSources, p = norm(partner), hit = null;
  Object.keys(L.map).forEach(function (k) { if (norm(k) === p) hit = L.map[k]; });
  if (!hit) return L.unknown;
  if (typeof hit === 'string') return hit;
  return (hit.ifSellerTeam && hit.ifSellerTeam[sellerSub]) || hit['else'];
}
/* a case's lead source: the Salesforce partner; until a daily file carries the case, the campaign typed on Schedulers Data */
function leadOf(row, sellerSub) {
  if (row.partnerRaw == null && row.campaignRpt != null) {
    var map = R.derived.campaignFromLeadSource, c = norm(row.campaignRpt);
    for (var k in map) if (norm(map[k]) === c) return k;
  }
  return leadSourceOf(row.partnerRaw, sellerSub);
}
function leadGroupOf(key) { var G = R.leadSources.groups; for (var g in G) if (G[g].indexOf(key) > -1) return g; return null; }
function subOf(campaignRaw) { var m = String(campaignRaw == null ? '' : campaignRaw).match(new RegExp(R.teams.fromCampaignRaw)); return m ? R.teams.keys[m[1]] : null; }

/* ---------------------------------------------------------------- the case book ---- */
/* book = { rev, openedOn, openingBookOn, cases: { "<case number>": row }, events: [ … ] }
   row  = the vt_cases columns (plan DB-2) in camelCase; events = status changes only (FR-013). */
function emptyBook() { return { rev: 0, openedOn: null, openingBookOn: null, cases: {}, events: [] }; }
function better(a, b) { var P = R.status.sameExtractPrecedence; return P.indexOf(a) <= P.indexOf(b) ? a : b; }
function saleDayOf(firstSeen, openedOn) { return firstSeen > openedOn ? { soldOn: firstSeen, soldBasis: R.saleDay.basis } : { soldOn: null, soldBasis: R.saleDay.goLive }; }
function sameRow(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
/* one case row. The last six fields come from Schedulers Data alone (spec 072) and are null until it lands:
   an absence is never a nought, so a case the sheet does not carry shows "—" for its scheduler and its GWP. */
function newRow(cn, ext) {
  return { caseNumber: cn, status: null, statusOn: null, soldOn: null, soldBasis: null, firstSeen: ext, lastSeen: ext,
    apptOn: null, fittedOn: null, smAttempt: null, products: [], bundle: null, chargeEx: null, partnerRaw: null, leadSource: null,
    sellerName: null, sellerCb: null, sellerMatch: null, cancelReason: null,
    schedulerName: null, schedulerCb: null, gwpRpt: null, referringName: null, referringCb: null, campaignRpt: null, resultRpt: null };
}
/* WHICH SALE-DAY BASIS WINS (rule book saleDay.basisPrecedence, plan U-4): schedulers_data > opening_book >
   first_seen. A daily file supplies first_seen, so it may only (re)compute the sale day while the row carries
   no better basis — 'unknown' (the go-live book) is not in the list and is recomputed, exactly as before 072. */
function basisHolds(basis) { return basis != null && R.saleDay.basisPrecedence.indexOf(basis) > -1 && basis !== R.saleDay.basis; }

/* Apply one observed case to its row (FR-011..FR-016). `rel` is where this extract sits against the
   last extract that carried the case: 'new' | 'newer' | 'same' | 'older'. */
function applyObs(prev, o, kind, ext, rel, ctx) {
  var row = prev ? copy(prev) : newRow(o.cn, ext);
  if (row.cancelReason === undefined) row.cancelReason = null;
  var obsDeact = kind === 'bi' && !!o.deactivated;
  var obsStatus = obsDeact ? 'cancelled' : kind === 'bi' ? R.status.fromBi : o.status, wins = rel === 'new' || rel === 'newer' || rel === 'same';
  var st = nextStatus(row, obsStatus, obsDeact, kind, ext, rel, ctx.inactiveOn), next = st.status;
  var set = function (k, v, overwrite) { if (v != null && (overwrite || row[k] == null)) row[k] = v; };
  if (kind === 'bi') { set('fittedOn', o.fittedOn, wins); set('chargeEx', o.chargeEx, wins); set('bundle', o.bundle, false); }
  else { set('apptOn', o.apptOn, wins); set('smAttempt', o.attempt, wins); set('bundle', o.bundle, wins); }
  row.products = union(row.products, o.products);
  /* the seller and partner come from S&M first (identity.sellerFrom): BI only fills a blank */
  var smFirst = kind === 'sm' && wins;
  /* a sale Schedulers Data added carries the seller typed on the sheet: the first daily file to carry it names the
     Salesforce seller, which is the record (identity.sellerFrom) — unless that name fits nobody and the typed one does */
  var typed = !!prev && prev.soldBasis === 'schedulers_data' && !(prev.products || []).length && prev.smAttempt == null && prev.chargeEx == null;
  var who = o.seller && (smFirst || !row.sellerName || typed) ? resolveSeller(o.seller, ctx.roster, ctx.aliases) : null;
  if (who && (smFirst || !typed || who.code || !row.sellerCb)) { row.sellerName = who.name; row.sellerCb = who.code; row.sellerMatch = who.method; }
  set('partnerRaw', o.partner, smFirst);
  /* SPEC 081 D1: the two optional S&M columns fill the scheduler and the referrer through the Schedulers Data chain
     (scheduler against the scheduling sub only, referrer against the whole list). Fill-only: a blank never erases, and
     a value already on the row (an earlier file, or a master upload, which always wins) is never overwritten. */
  var got = { scheduler: null, referring: null };
  if (kind === 'sm' && o.scheduler && row.schedulerName == null) {
    var sw = resolveSeller(o.scheduler, ctx.schedRoster, ctx.aliases); row.schedulerName = sw.name; row.schedulerCb = sw.code; got.scheduler = sw;
  }
  if (kind === 'sm' && o.referring && row.referringName == null) {
    var rw = resolveSeller(o.referring, ctx.roster, ctx.aliases); row.referringName = rw.name; row.referringCb = rw.code; got.referring = rw;
  }
  var team = row.sellerCb && ctx.subOfCode[row.sellerCb];
  row.leadSource = leadOf(row, team || null);
  row.firstSeen = minD(row.firstSeen, ext); row.lastSeen = maxD(row.lastSeen, ext);
  if (!basisHolds(row.soldBasis)) { var sd = saleDayOf(row.firstSeen, ctx.openedOn); row.soldOn = sd.soldOn; row.soldBasis = sd.soldBasis; }
  var event = null;
  if (next !== row.status || st.reason !== row.cancelReason) {
    var on = next === 'cancelled' && st.reason === 'deactivated' && row.status !== 'cancelled' ? deactDay(o.deactivatedOn, ext, row.statusOn) : maxD(ext, row.statusOn);
    event = { caseNumber: o.cn, onDate: on, from: row.status, to: next, apptOn: row.apptOn, reason: next === 'cancelled' ? st.reason : null };
    row.status = next; row.statusOn = on; row.cancelReason = next === 'cancelled' ? st.reason : null;
  }
  return { row: row, event: event, got: got };
}
/* THE STATUS ONE OBSERVATION LEADS TO (A7 + the derived-cancellation fix R2–R4). Same extract: Cancelled (deactivated) >
   Fitted > Missed > Scheduled. Newer extract: decides between Missed and Scheduled; Fitted is terminal except to an explicit
   deactivation. A case cancelled because it DROPPED out of both files returns to whatever a file of its cancellation day or
   later says (a late file for an earlier day never un-cancels it). A DEACTIVATED case returns only on a newer BI row that is
   Active again, of its cancellation day or later and not older than the newest BI Inactive (spec 087) — a Scheduled & Missed booking cannot reactivate a contract. A case the
   schedulers REPORTED cancelled (spec 087) is Fitted as soon as BI Active carries it. An older extract never changes a status. */
function nextStatus(row, obs, obsDeact, kind, ext, rel, inactiveOn) {
  var prev = row.status, why = row.cancelReason || null, out = function (s) { return { status: s, reason: s === 'cancelled' ? 'deactivated' : null }; };
  if (rel === 'new') return out(obs);
  if (prev === 'cancelled' && why === 'reported' && kind === 'bi') return rel === 'older' ? { status: prev, reason: why } : out(obs);
  if (prev === 'cancelled' && why !== 'deactivated') return ext >= row.statusOn ? out(obs) : { status: prev, reason: why };
  if (prev === 'cancelled') return kind === 'bi' && !obsDeact && rel === 'newer' && ext >= row.statusOn && !(inactiveOn && ext < inactiveOn) ? out(R.status.fromBi) : { status: prev, reason: why };
  if (R.status.terminal.indexOf(prev) > -1) return obsDeact && rel !== 'older' ? out('cancelled') : { status: prev, reason: null };
  if (kind === 'sm' && ext < row.statusOn) return { status: prev, reason: null };   // a newer sheet has already placed it (spec 087)
  if (rel === 'same') return out(better(prev, obs));
  if (rel === 'newer') return out(obs);
  return { status: prev, reason: why };
}
/* the day a deactivation counts from: its own date, never before the case's last status day, never after the extract */
function deactDay(d, ext, prevOn) { return maxD(minD(d || ext, ext), prevOn && prevOn <= ext ? prevOn : null); }

/* BACK-BUILDING THE EARLIER CYCLES (owner decision, spec 072 Q5). The master sheet carries sale dates that reach
   months behind the first daily upload, so loading it populates every business cycle those dates fall in — the
   dashboard can then ask for an earlier cycle, and `prev` is a real comparison instead of "—". How far back: exactly
   as far as the file's own earliest sale date, never further, and never a cycle invented out of nothing. The EARLIEST
   cycle is PARTIAL by construction (the file starts mid-cycle), so it is labelled as such with its first sale date,
   and the flag travels with it so the screen can say so rather than imply a whole month. */
function cyclesOf(byCycle, firstSale) {
  var keys = sortedKeys(byCycle);
  return keys.map(function (k, i) {
    var c = cycleByKey(k), partial = i === 0 && firstSale != null && firstSale > c.from;
    return { key: k, from: c.from, to: c.to, cases: byCycle[k], partial: !!partial, firstSale: firstSale,
      words: partial ? 'Partial: this file\'s earliest sale is ' + firstSale + ', so ' + k + ' holds only the part of the business month (' + c.from + ' to ' + c.to + ') the file reaches back to.'
        : k + ' (' + c.from + ' to ' + c.to + ') is covered in full by this file.' };
  });
}
/* the cycles a BOOK covers, newest first: the business months its sale days fall in (the back-built history). */
function cyclesInBook(book) {
  var byCycle = {}, firstSale = null;
  sortedKeys((book && book.cases) || {}).forEach(function (cn) {
    var d = book.cases[cn].soldOn; if (!d) return;
    byCycle[cycleOf(d).key] = (byCycle[cycleOf(d).key] || 0) + 1; firstSale = minD(firstSale, d);
  });
  return cyclesOf(byCycle, firstSale);
}
/* the previous cycle as dashboard()'s `prev` argument, computed from the back-built book (plan §P: the frozen
   kv:vt-digest-cycle-* is still preferred when one exists — the page passes whichever it has). Pure: no clock,
   and no recursion (the inner call is asked without a prev of its own). */
function prevCycleFor(book, roster, cycleKey, opts) {
  opts = opts || {};
  var cyc = cycleByKey(cycleKey), prevKey = cycleOf(addDays(cyc.from, -1)).key, cov = null;
  cyclesInBook(book).forEach(function (c) { if (c.key === prevKey) cov = c; });
  /* asked at TODAY'S as-at, not the old cycle's end: the book only knows each case's position NOW, which is also
     what the owner's workbook shows for an earlier month. The view still selects on the SALE DATE of that cycle. */
  var d = dashboard(book, roster, { cycleKey: prevKey, view: opts.view || R.views.default, asOf: opts.asOf, isDataOnlyDay: opts.isDataOnlyDay });
  var ch = {}; d.channels.forEach(function (t) { ch[t.k] = { sales: t.sales, fitted: t.fitted }; });
  /* an absence is not a nought (non-negotiable 6): a cycle the book does not reach carries NO counts, so every
     change on the page reads the absent marker with the reason in words, never 0 and never a percentage of nothing. */
  return { cycle: prevKey, present: !!cov, partial: !!(cov && cov.partial), words: cov ? cov.words : 'No sale in the book falls in ' + prevKey + ', so there is no previous cycle to compare with.',
    counts: !cov ? null : { sales: d.counts.sales, fitted: d.counts.fitted, cancelled: d.counts.cancelled, missed: d.counts.missed,
      achievement: d.budget ? d.budget.achievement : null, channels: ch } };
}

/* merge(book, parsed, {extractOn, roster, aliases}) → { book, cases (changed rows), events (new),
   counts, unmatched, warnings }. Pure and deterministic: the input book is never touched. */
var CANCEL_COUNT = { dropped: 'cancelledDropped', deactivated: 'cancelledDeactivated', reported: 'cancelledReported' };
function moveTo(row, to, on, reason) {
  var e = { caseNumber: row.caseNumber, onDate: on, from: row.status, to: to, apptOn: row.apptOn, reason: to === 'cancelled' ? reason : null };
  row.status = to; row.statusOn = on; row.cancelReason = e.reason;
  return e;
}
/* WHERE SCHEDULERS DATA PLACES A SALE (spec 087 R5), or null to leave it. New to the book: the Result, else Scheduled — a
   typed Fitted is not added at all (merge counts it): only BI Active says Fitted, because fitments pay commission, and
   calling it Scheduled would be untrue. Still open, or cancelled on weaker evidence (dropped,
   reported): the Result. Fitted and deactivated are BI Active's and BI Inactive's to decide. */
function sheetStatus(row, result, ext) {
  var says = R.columns.schedulers.resultAppliesTo.indexOf(result) > -1 ? result : null;
  if (!row.status) return says || 'scheduled';
  if (!says || says === row.status || ext < row.lastSeen || ext < row.statusOn) return null;
  return R.status.open.indexOf(row.status) > -1 || (row.status === 'cancelled' && row.cancelReason !== 'deactivated') ? says : null;
}
/* may Schedulers Data ADD a sale of this day? The sheet's own business month: yes. An earlier, closed month: only once its
   final BI Active is in, because adding the unfitted sales without the fitted ones makes that month's rate wrong. */
function monthTakesSales(soldOn, ext, receipts) {
  var c = cycleOf(soldOn), last = c.to;
  if (c.key >= cycleOf(ext).key) return true;
  while (!isWorkingDay(last)) last = addDays(last, -1);
  return receipts.some(function (u) { return u && u.state === 'committed' && u.kind === 'bi_fitted' && u.extract_on >= last && u.extract_on <= c.to; });
}
function newestReceipt(receipts, kind) { return (receipts || []).reduce(function (d, u) { return u && u.state === 'committed' && u.kind === kind ? maxD(d, u.extract_on) : d; }, null); }
function merge(book, parsed, opts) {
  book = book || emptyBook(); opts = opts || {};
  var ext = opts.extractOn, kind = parsed.kind, cases = copy(book.cases || {}), changed = [], events = [];
  var counts = { rows: parsed.rows || 0, vtLines: parsed.vtLines != null ? parsed.vtLines : (parsed.lines || 0), cases: 0, 'new': 0, toFitted: 0, toMissed: 0, toScheduled: 0,
    toCancelled: 0, cancelledDropped: 0, cancelledDeactivated: 0, reappeared: 0, completeDay: null,
    changed: 0, skippedFooter: parsed.skippedFooter || 0, skippedBlank: parsed.skippedBlank || 0, notInBook: 0 };
  var TO = { fitted: 'toFitted', missed: 'toMissed', scheduled: 'toScheduled', cancelled: 'toCancelled' }, cancel = null;
  var tallyEvent = function (e) { counts[TO[e.to]]++; if (e.to === 'cancelled') counts[CANCEL_COUNT[e.reason]]++; else if (e.from === 'cancelled') counts.reappeared++; };
  var out = { rev: book.rev || 0, openedOn: book.openedOn || null, openingBookOn: book.openingBookOn || null, cases: cases, events: null };
  var unmatched = {}, warnings = (parsed.warnings || []).slice(), sch = null;
  if (!ext) throw new Error('merge needs opts.extractOn');
  if (kind === 'schedulers_data') {
    /* SPEC 072 B2. The sheet supplies three facts nothing else carries — Scheduler (J), GWP (E) and the true sale
       Date (B) — plus the referrer, the campaign it typed and its hand-typed Result. IT NEVER SETS A STATUS: the
       daily exports and the engine's own rules (including derived cancellation) decide that, and a Result that
       disagrees is COUNTED BY DIRECTION and shown, never applied (FR-012, rule book disagree.resultApplied=false). */
    counts.redated = { from_schedulers_data: 0, from_opening_book: 0, from_first_seen: 0, from_unknown: 0, unchanged: 0 };
    counts.schedulersSet = 0; counts.gwpSet = 0; counts.referrersSet = 0;
    /* only the NEWEST sheet places a sale (R6); with no receipts there is no proof it is, so nothing is added or moved */
    var newer = newestReceipt(opts.receipts, 'schedulers_data'), place = Array.isArray(opts.receipts) && !(newer && newer > ext);
    if (Array.isArray(opts.receipts)) { counts.statusApplied = place; counts.cancelledReported = 0; counts.waitingForBi = 0; counts.closedMonth = 0; }
    var closed = {}, uSch = {}, dir = {}, dtotal = 0, byCycle = {}, firstSale = null;
    sortedKeys(parsed.cases).forEach(function (cn) {
      counts.cases++;
      var p = parsed.cases[cn], prev = cases[cn];
      var fitted = p.result === R.status.fromBi, shut = !prev && place && !fitted && !monthTakesSales(p.soldOn, ext, opts.receipts);
      if (shut) { var mk = cycleOf(p.soldOn).key; closed[mk] = (closed[mk] || 0) + 1; counts.closedMonth++; }
      if (!prev && (!place || fitted || shut)) { counts.notInBook++; if (place && fitted) counts.waitingForBi++; return; }   /* counted, never invented */
      var row = prev ? copy(prev) : newRow(cn, minD(p.soldOn, ext));
      var was = row.soldBasis, same = row.soldOn === p.soldOn && was === 'schedulers_data';
      row.soldOn = p.soldOn; row.soldBasis = 'schedulers_data';
      counts.redated[same ? 'unchanged' : was === 'opening_book' ? 'from_opening_book' : was === 'schedulers_data' ? 'from_schedulers_data'
        : was === R.saleDay.basis ? 'from_first_seen' : 'from_unknown']++;
      if (!prev) {
        counts['new']++; counts.redated.from_unknown--;          /* a new sale is not a re-dated one */
        var by = p.agent ? resolveSeller(p.agent, opts.roster, opts.aliases || {}) : null;
        if (by) { row.sellerName = by.name; row.sellerCb = by.code; row.sellerMatch = by.method; if (!by.code) unmatched[by.name] = (unmatched[by.name] || 0) + 1; }
      }
      if (p.scheduler) {
        var who = resolveSeller(p.scheduler, (opts.roster || []).filter(function (r) { return !r.sub || r.sub === 'scheduling'; }), opts.aliases || {});
        row.schedulerName = who.name; row.schedulerCb = who.code; counts.schedulersSet++;
        if (!who.code) uSch[who.name] = (uSch[who.name] || 0) + 1;
      }
      if (p.gwp != null) { row.gwpRpt = p.gwp; counts.gwpSet++; }
      if (p.referring) {
        var rf = resolveSeller(p.referring, opts.roster, opts.aliases || {});
        row.referringName = rf.name; row.referringCb = rf.code; counts.referrersSet++;
      }
      if (p.campaignRaw) row.campaignRpt = p.campaignRaw;
      row.resultRpt = p.result || null;
      if (place) {
        var to = sheetStatus(row, p.result, ext), open = !row.status || R.status.open.indexOf(row.status) > -1;
        if (open && p.apptOn && ext >= row.lastSeen) row.apptOn = p.apptOn;
        if (to) { var ev = moveTo(row, to, prev ? ext : minD(ext, cycleOf(p.soldOn).to), 'reported'); events.push(ev); tallyEvent(ev); }
        if (p.result === R.status.fromBi && R.status.open.indexOf(row.status) > -1) counts.waitingForBi++;
        if (!prev) row.leadSource = leadOf(row, null);
      }
      if (p.result && R.status.values.indexOf(p.result) > -1 && row.status && p.result !== row.status) {
        var k = p.result + ' -> ' + row.status; dir[k] = (dir[k] || 0) + 1; dtotal++;
      }
      var ck = cycleOf(row.soldOn).key;
      byCycle[ck] = (byCycle[ck] || 0) + 1;
      firstSale = minD(firstSale, row.soldOn);
      if (!prev || !sameRow(row, prev)) { cases[cn] = row; changed.push(row); }
    });
    /* U-5 · the sheet's pre-upload sale dates are what opening_book_on has always meant, so it is set exactly as the
       opening book set it (first value kept). trackFrom, the working-day count, every SPD and every Target
       Achievement therefore read exactly as they would have with the opening book — nothing about the rating moves. */
    out.openingBookOn = out.openingBookOn || ext;
    sch = { disagree: { total: dtotal, byDirection: dir }, cycles: cyclesOf(byCycle, firstSale),
      unmatchedSchedulers: sortedKeys(uSch).map(function (n) { return { name: n, cases: uSch[n] }; }) };
    if (Array.isArray(opts.receipts) && !place) warnings.push('A newer Schedulers Data (' + newer + ') is already loaded, so this one adds no sale and moves no status.');
    if (counts.closedMonth) warnings.push(counts.closedMonth + ' unfitted sale(s) of closed business months (' + sortedKeys(closed).map(function (k) { return k + ': ' + closed[k]; }).join(', ')
      + ') are counted and left out, because the final BI Active of that month is not loaded and adding them alone would pull its Fitment Rate down. Load that month\'s full BI Active with its last day in the name (for example "BI Active 251126.xlsx"); the next Schedulers Data then adds them.');
    if (counts.notInBook > counts.closedMonth && place) warnings.push((counts.notInBook - counts.closedMonth) + ' sale(s) this sheet calls Fitted are not in the Vehicle Tracking book. They are counted and left out until a BI Active file carries them: load the BI Active export of the month they were sold in.');
    if (counts.notInBook && !place) warnings.push(counts.notInBook + ' case(s) in this file are not in the Vehicle Tracking book, so they were counted and left alone — the daily exports have not carried them yet.');
    if (dtotal && !place) warnings.push(dtotal + ' case(s) carry a Result that disagrees with the status the daily exports decided: counted and shown, never applied.');
  } else if (kind === 'bi_inactive') {
    /* SPEC 087 R3. The file says which contracts are cancelled; it changes a case's status and nothing else, and never
       marks the case as "seen", so the next BI Active still decides whether it is live.
       R14 (owner, 23 Dec 2026): a case the book never held was sold and cancelled between two uploads. It is added as a
       Cancelled sale of the day its contract was made: a sale, not a fitment, and no value. The proof it was never seen
       live is a loaded BI Active of its cancellation day or later that does not carry it; without that, without a seller,
       or in a closed month still short of its final BI Active, it is counted and left out, and the next file asks again. */
    var early = {}, activeTo = newestReceipt(opts.receipts, 'bi_fitted');
    counts.stillActive = 0; counts.alreadyCancelled = 0; counts.partlyActive = parsed.partlyActive || 0;
    sortedKeys(parsed.cases).forEach(function (cn) {
      counts.cases++;
      var prev = cases[cn], p = parsed.cases[cn];
      if (!prev) {
        var made = minD(p.createdOn, ext), gone = made && maxD(deactDay(p.deactivatedOn, ext, null), made), proven = !!(gone && p.seller && activeTo && activeTo >= gone);
        if (!proven) { counts.notInBook++; return; }
        if (!monthTakesSales(made, ext, opts.receipts)) { var mk = cycleOf(made).key; early[mk] = (early[mk] || 0) + 1; counts.notInBook++; return; }
        var add = newRow(cn, ext), who = resolveSeller(p.seller, opts.roster || [], opts.aliases || {});
        add.soldOn = made; add.soldBasis = R.saleDay.basis; add.products = p.products.slice(); add.bundle = p.bundle; add.partnerRaw = p.partner;
        add.sellerName = who.name; add.sellerCb = who.code; add.sellerMatch = who.method;
        if (!who.code) unmatched[who.name] = (unmatched[who.name] || 0) + 1;
        add.leadSource = leadOf(add, ((opts.roster || []).filter(function (r) { return r.code === who.code; })[0] || {}).sub || null);
        var born = moveTo(add, 'cancelled', gone, 'deactivated');
        cases[cn] = add; changed.push(add); events.push(born); tallyEvent(born); counts['new']++;
        return;
      }
      if (prev.status === 'cancelled') {
        counts.alreadyCancelled++;
        /* the contract is the stronger evidence: a sale typed or inferred Cancelled is now proven, so no later sheet undoes it */
        if (prev.cancelReason !== 'deactivated' && prev.lastSeen <= ext) { var up = copy(prev); up.cancelReason = 'deactivated'; cases[cn] = up; changed.push(up); }
        return;
      }
      if (prev.lastSeen > ext || (prev.lastSeen === ext && prev.status === R.status.fromBi)) { counts.stillActive++; return; }
      var row = copy(prev), ev = moveTo(row, 'cancelled', maxD(deactDay(parsed.cases[cn].deactivatedOn, ext, prev.statusOn), prev.statusOn), 'deactivated');
      cases[cn] = row; changed.push(row); events.push(ev); tallyEvent(ev);
    });
    if (sortedKeys(early).length) warnings.push('Cancelled sale(s) of closed business months (' + sortedKeys(early).map(function (k) { return k + ': ' + early[k]; }).join(', ')
      + ') are counted and left out, because the final BI Active of that month is not loaded.');
  } else {
    if (!out.openedOn) out.openedOn = ext;
    var ctx = { roster: opts.roster || [], aliases: opts.aliases || {}, openedOn: out.openedOn, subOfCode: {} };
    ctx.roster.forEach(function (r) { ctx.subOfCode[r.code] = r.sub; });
    ctx.schedRoster = ctx.roster.filter(function (r) { return !r.sub || r.sub === 'scheduling'; });
    ctx.inactiveOn = newestReceipt(opts.receipts, 'bi_inactive');
    var uSchD = {};
    if (kind === 'sm') { counts.schedulersSet = 0; counts.referrersSet = 0; }
    sortedKeys(parsed.cases).forEach(function (cn) {
      counts.cases++;
      var prev = cases[cn], o = copy(parsed.cases[cn]); o.cn = cn;
      var rel = !prev ? 'new' : ext > prev.lastSeen ? 'newer' : ext === prev.lastSeen ? 'same' : 'older';
      var r = applyObs(prev, o, kind, ext, rel, ctx);
      if (r.got.scheduler) { counts.schedulersSet++; if (!r.got.scheduler.code) uSchD[r.got.scheduler.name] = (uSchD[r.got.scheduler.name] || 0) + 1; }
      if (r.got.referring) counts.referrersSet++;
      if (!prev) counts['new']++;
      if (r.event) { events.push(r.event); tallyEvent(r.event); }
      if (!r.row.sellerCb && r.row.sellerName) unmatched[r.row.sellerName] = (unmatched[r.row.sellerName] || 0) + 1;
      if (!prev || !sameRow(r.row, prev)) { cases[cn] = r.row; changed.push(r.row); }
    });
    /* R1 · DERIVED CANCELLATION, after every observation of this file is applied (so the day's union is in last_seen) */
    cancel = dropCheck(kind, ext, opts.receipts);
    counts.completeDay = cancel.complete;
    if (cancel.evaluate) {
      var seen = {}; changed.forEach(function (row) { seen[row.caseNumber] = 1; });
      sortedKeys(cases).forEach(function (cn) {
        var row = cases[cn];
        if (R.status.cancellation.dropped.from.indexOf(row.status) < 0 || !(row.lastSeen < ext)) return;
        var nr = copy(row), e = { caseNumber: cn, onDate: ext, from: row.status, to: 'cancelled', apptOn: row.apptOn, reason: 'dropped' };
        nr.status = 'cancelled'; nr.statusOn = ext; nr.cancelReason = 'dropped';
        cases[cn] = nr; events.push(e); tallyEvent(e);
        if (seen[cn]) changed = changed.map(function (x) { return x.caseNumber === cn ? nr : x; }); else changed.push(nr);
      });
      cancel.cancelled = counts.cancelledDropped;
    }
    if (kind === 'sm') {
      sch = { disagree: null, cycles: null, unmatchedSchedulers: sortedKeys(uSchD).map(function (n) { return { name: n, cases: uSchD[n] }; }) };
      if (parsed.optional) counts.optionalColumns = copy(parsed.optional);
    }
  }
  counts.changed = changed.length;
  out.events = (book.events || []).concat(events);
  return { book: out, cases: changed, events: events, counts: counts, cancel: cancel,
    unmatched: sortedKeys(unmatched).map(function (n) { return { name: n, cases: unmatched[n] }; }), warnings: warnings,
    disagree: sch ? sch.disagree : null, unmatchedSchedulers: sch ? sch.unmatchedSchedulers : null, cycles: sch ? sch.cycles : null };
}
/* R1 · WHEN A FILE MAY CANCEL (the derived-cancellation fix). An extract day is COMPLETE once a BI Active Fitted AND a
   Scheduled & Missed file of that date are committed; `receipts` are the committed vt_uploads rows the station read AFTER
   the book (so any commit in between moves the revision and this upload's commit is refused and re-merged), and the file
   being merged counts as committed. The day is evaluated by the file that completes it, and only when no LATER extract
   day is complete: a gap day never cancels anything (it never completes), a late file for an older day cancels nothing
   (a newer complete day already decided), and re-sending a file finds nothing open that is absent. No receipts → no proof
   the day is complete → nothing is cancelled. Pure: dates only, no clock. */
var KIND_OF = { bi: 'bi_fitted', sm: 'sched_missed' };
function dropCheck(kind, ext, receipts) {
  var need = R.status.cancellation.dropped.completeDay, have = {}, mine = KIND_OF[kind];
  var res = { complete: false, evaluate: false, newerComplete: null, waitingFor: null, cancelled: 0, note: null };
  if (!mine) return res;
  if (!Array.isArray(receipts)) { res.note = 'The upload receipts were not read, so no sale is marked cancelled from this file.'; return res; }
  receipts.forEach(function (u) { if (u && u.state === 'committed' && need.indexOf(u.kind) > -1 && u.extract_on) (have[u.extract_on] = have[u.extract_on] || {})[u.kind] = 1; });
  (have[ext] = have[ext] || {})[mine] = 1;
  var full = function (d) { return need.every(function (k) { return have[d][k]; }); };
  res.complete = full(ext);
  sortedKeys(have).forEach(function (d) { if (d > ext && full(d)) res.newerComplete = d; });
  var GAP = { bi_fitted: 'BI Active Fitted', sched_missed: 'Scheduled & Missed' };
  /* once BI Inactive is in use the cancellations are read, not inferred (spec 087) */
  if (newestReceipt(receipts, 'bi_inactive')) { res.note = 'Cancellations come from the BI Inactive file.'; return res; }
  if (!res.complete) { res.waitingFor = need.filter(function (k) { return !have[ext][k]; }).map(function (k) { return GAP[k]; }); res.note = 'Waiting for the ' + res.waitingFor.join(' and ') + ' file of ' + ext + ': one file alone never marks a sale cancelled.'; return res; }
  if (res.newerComplete) { res.note = ext + ' is complete, but a newer complete day (' + res.newerComplete + ') already decided which sales dropped out, so nothing is cancelled from this file.'; return res; }
  res.evaluate = true; res.note = ext + ' is complete (both files are in): open sales that are in neither file are now Cancelled (dropped out of both files).';
  return res;
}
/* Convert the vt_book() RPC value (plan DB-3, positional arrays) into a book. The last three columns (Phase C) carry
   what merge and model read back — without partnerRaw a re-read book re-folded every lead source to 'other'. */
/* the last seven are Schedulers Data's own (spec 072 DB-3), APPENDED so every earlier position is unmoved:
   a book read from a database that has not run migration-073 yet simply answers null for them. */
var BOOK_COLS = ['caseNumber', 'status', 'statusOn', 'soldOn', 'soldBasis', 'firstSeen', 'lastSeen', 'apptOn', 'fittedOn', 'products', 'chargeEx', 'leadSource', 'sellerName', 'sellerCb', 'sellerMatch', 'smAttempt', 'bundle', 'partnerRaw', 'cancelReason',
  'schedulerName', 'schedulerCb', 'gwpRpt', 'referringName', 'referringCb', 'campaignRpt', 'resultRpt'];
var EVENT_COLS = ['caseNumber', 'onDate', 'from', 'to', 'apptOn', 'reason'];
function bookFromRpc(v) {
  var b = emptyBook(); if (!v) return b;
  b.rev = v.rev || 0; b.openedOn = v.openedOn || v.opened_on || null; b.openingBookOn = v.openingBookOn || v.opening_book_on || null;
  (v.cases || []).forEach(function (a) { var r = {}; BOOK_COLS.forEach(function (k, i) { r[k] = a[i] == null ? null : a[i]; }); r.caseNumber = cnKey(r.caseNumber); r.products = r.products || []; b.cases[r.caseNumber] = r; });
  b.events = (v.events || []).map(function (a) { var e = {}; EVENT_COLS.forEach(function (k, i) { e[k] = a[i] == null ? null : a[i]; }); e.caseNumber = cnKey(e.caseNumber); return e; });
  return b;
}
/* FR-006: thin pulls are refused (BI) or need the quiet-day tick (S&M); a file with no VT line is refused. */
function guardUpload(kind, cases, lastCount, quietAck, prevMonthCount) {
  var G = R.guards;
  if (!cases) return { ok: false, reason: 'This file has no Vehicle Tracking lines.' };
  /* THE FIRST BI FILE OF A MONTH MEETS THE PREVIOUS MONTH'S LAST (task B5, 30 Nov 2026). Inside a month a BI file is compared
     with the one before; the first of a new month had nothing to meet, so "BI Active 281126.xlsx" (166 VT cases against
     1,104 on November's last) loaded unquestioned. It is held and the uploader asked — a genuinely different export is the
     usual cause — and loads once they confirm (quietAck), with the confirmation on the receipt. Never refused outright: a
     new month can legitimately start smaller. */
  if (kind === 'bi' && (lastCount == null || !(lastCount > 0)) && prevMonthCount > 0 && cases < G.thinBiShare * prevMonthCount) {
    var fmt = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
    if (!quietAck) return { ok: false, ask: true, reason: 'This is the first BI file of the business month and carries ' + fmt(cases) + ' Vehicle Tracking cases against '
      + fmt(prevMonthCount) + ' on the last BI file of the previous month. Check it is the full daily BI Active export (not a filtered or partial copy); if it is, confirm to load it.' };   // N1 (2026-12-08): the VT BI file IS "BI Active" since spec 079
    return { ok: true, reason: 'Loaded after the uploader confirmed it: the first BI file of the business month with ' + fmt(cases) + ' Vehicle Tracking cases against ' + fmt(prevMonthCount) + ' on the previous month\'s last.', quietDay: true };
  }
  if (lastCount == null || !(lastCount > 0)) return { ok: true, reason: null };
  var share = kind === 'bi' ? G.thinBiShare : G.thinSmShare;
  if (cases >= share * lastCount) return { ok: true, reason: null };
  if (kind !== 'bi' && quietAck) return { ok: true, reason: 'Accepted as a genuine quiet day: ' + cases + ' cases against ' + lastCount + ' on the previous file.', quietDay: true };
  /* 'schedulers' (spec 072 U-6) rides the S&M share: the master sheet is the whole history, so its case count only
     grows and a suddenly short file is a bad export, not a quiet day - but the acknowledgement still exists for the
     uploader who knows better, exactly as for Scheduled & Missed. */
  var WHICH = { bi: 'BI file of this business month', sm: 'Scheduled & Missed file', schedulers: 'Schedulers Data file' };
  return { ok: false, reason: 'Refused as a thin pull: ' + cases + ' cases against ' + lastCount + ' on the previous ' + (WHICH[kind] || 'file of this kind') + '.' };
}

/* A BI ACTIVE THAT CARRIES ON FROM THE LAST ONE (spec 087 R12). The export holds Salesforce's CURRENT SALES MONTH, and that
   restarted on 16 Dec 2026, inside our business month: 275 cases for 16-21 Dec against 986 for 26 Nov on. A count against the
   last file cannot tell that from a cut-off export; the book can. The file is whole when (a) no day is missing between the last
   fitment the book already has and the file's first day (Sundays and public holidays are not missed), and (b) it carries at least
   thinBiShare of the fitments the book already has from the file's own days. → {ok, reason} in words either way. */
function continuesBi(book, parsed, isDataOnlyDay) {
  if (!book || !parsed || !parsed.from || !parsed.through) return { ok: false, reason: '' };
  var upTo = null, known = 0, carried = 0, gap = [];
  Object.keys(book.cases).forEach(function (cn) {
    var c = book.cases[cn], d = c.fittedOn; if (!d) return;
    if (d < parsed.from) upTo = maxD(upTo, d);
    else if (d <= parsed.through && c.status === 'fitted') { known++; if (parsed.cases[cn]) carried++; }
  });
  if (!upTo) return { ok: false, reason: '' };
  for (var d = addDays(upTo, 1); d < parsed.from && gap.length < 40; d = addDays(d, 1)) if (dow(d) === 6 || isWorkingDay(d, isDataOnlyDay)) gap.push(d);
  if (gap.length) return { ok: false, reason: ' It starts on ' + parsed.from + ' and the newest fitment already loaded is ' + upTo + ', so ' + gap.slice(0, 5).join(', ') + (gap.length > 5 ? ' and more' : '') + ' would be in no file. Load the file that covers those days first.' };
  if (carried < R.guards.thinBiShare * known) return { ok: false, reason: ' It covers ' + parsed.from + ' to ' + parsed.through + ' but carries only ' + carried + ' of the ' + known + ' fitments already loaded for those days, so it looks cut off. Export it again.' };
  return { ok: true, reason: 'This BI Active starts on ' + parsed.from + ' (a new sales month in the export) and carries on from ' + upTo + ', already loaded: no day is missing.' };
}

/* ---------------------------------------------------------------- budgets ---- */
/* CYCLE TARGETS ENTERED IN THE APP (spec 074, migration-074 vt_cycle_targets). A business month's budgets used to be typed
   into this rule book, so every new month needed a code edit and ran on the previous month's numbers until then. Now the VT
   Upload Station's "Cycle targets" panel stores them per cycle and PULSE hands them here before modelling:
     setCycleTargets([{cycle_key, targets:{budgets?, cycleBudget?, convTarget?}, rev, updated_by, updated_at}])
   For one cycle an entered table REPLACES the rule book's table of the same name (fitment, spd, missed, …); a cycle with
   nothing entered and nothing in the rule book carries the latest earlier cycle forward, and every page names the cycle
   used. The rule book keeps November as the seed. Deterministic: the same entries give the same model. */
var LIVE = {};
function setCycleTargets(rows) {
  var next = {};
  (Array.isArray(rows) ? rows : []).forEach(function (r) {
    if (!r || !/^cycle-\d{4}-(0[1-9]|1[0-2])$/.test(String(r.cycle_key || '')) || !r.targets || typeof r.targets !== 'object') return;
    next[r.cycle_key] = { targets: r.targets, rev: +r.rev || 0, by: r.updated_by || null, at: r.updated_at || null };
  });
  LIVE = next; return sortedKeys(LIVE);
}
function cycleTargets() { var o = {}; sortedKeys(LIVE).forEach(function (k) { o[k] = { targets: LIVE[k].targets, rev: LIVE[k].rev, by: LIVE[k].by, at: LIVE[k].at }; }); return o; }
/* one cycle's section: its rule-book tables (or, with none, the previous cycle's — carried forward) with any table entered
   in the app laid over them, table by table — so entering only December's fitment keeps November's missed budget */
function sectionAt(section, k) {
  var rb = section === 'budgets' ? R.budgets[k] : R.cycleBudget[k], lv = LIVE[k] && LIVE[k].targets[section];
  if (rb && typeof rb !== 'object') rb = null;
  if (!lv || typeof lv !== 'object') return rb || null;
  if (!rb) { var prev = resolveSection(section, k, true); rb = prev ? prev.b : null; }
  var o = {}; for (var a in (rb || {})) o[a] = rb[a]; for (var b in lv) o[b] = lv[b]; return o;
}
function resolveSection(section, cycleKey, before) {   // before: only cycles strictly earlier than cycleKey
  var src = section === 'budgets' ? R.budgets : R.cycleBudget, seen = {};
  Object.keys(src).forEach(function (k) { if (/^cycle-/.test(k) && src[k] && typeof src[k] === 'object') seen[k] = 1; });
  Object.keys(LIVE).forEach(function (k) { if (LIVE[k].targets[section] && typeof LIVE[k].targets[section] === 'object') seen[k] = 1; });
  if (seen[cycleKey] && !before) return { cycle: cycleKey, b: sectionAt(section, cycleKey), entered: !!(LIVE[cycleKey] && LIVE[cycleKey].targets[section]) };
  var earlier = sortedKeys(seen).filter(function (k) { return k < cycleKey; });
  if (!earlier.length) return null;
  var k = earlier[earlier.length - 1];
  return { cycle: k, b: sectionAt(section, k), entered: !!(LIVE[k] && LIVE[k].targets[section]) };
}
function budgetFor(cycleKey) { var r = resolveSection('budgets', cycleKey); return r ? { cycle: r.cycle, b: r.b } : null; }
/* the VT conversion target (a percentage, like the VAS card's): entered per cycle, carried forward and named; none ⇒ null,
   and Conversion is shown, not scored */
function convTargetFor(cycleKey) {
  var ks = sortedKeys(LIVE).filter(function (k) { return k <= cycleKey && typeof LIVE[k].targets.convTarget === 'number' && LIVE[k].targets.convTarget > 0; });
  if (!ks.length) return null;
  var k = ks[ks.length - 1];
  return { cycle: k, v: LIVE[k].targets.convTarget, fallback: k !== cycleKey };
}
function pick(tbl, sub, tenure) { var t = tbl && (tbl[sub] || tbl['*']); if (t == null) return null; if (typeof t === 'number') return t; return t[tenure] != null ? t[tenure] : (t['*'] != null ? t['*'] : null); }
function fitBudget(bud, sub, tenure) { return bud ? pick(bud.b.fitment, sub, tenure) : null; }
function missBudget(bud, sub) { return bud ? pick(bud.b.missed, sub, null) : null; }
function canBudget(bud, sub) { return bud ? pick(bud.b.cancelled, sub || '*', null) : null; }   // shown beside Cancellation %, never scored (R7)
function spdBudget(bud, sub, tenure) { return bud ? pick(bud.b.spd, sub, tenure) : null; }   // the Sales Review SPD budget (the list's Target should equal it — the validator checks, F2)

/* ---------------------------------------------------------------- counts → rates ---- */
function rates(c, wd) {
  var r = copy(c), s = c.sales;
  r.fitRate = s > 0 ? c.fitted / s : null; r.missRate = s > 0 ? c.missed / s : null; r.schedRate = s > 0 ? c.scheduled / s : null;
  r.canRate = s > 0 && c.cancelled != null ? c.cancelled / s : null;   // over ALL the set's sales: a cancelled sale stays in Sales
  r.spd = wd > 0 ? (c.current != null ? c.current : c.sales) / wd : null;
  return r;
}
function inWin(d, w) { return !!d && d >= w.from && d <= w.to; }
/* One window over a set of case facts. mtd=true: the in-play set (Current + Rollover); else the
   cohort sold in the window. Statuses are as at the model's asOf (cohort columns); fitments, missed
   appointments, due-to-fit and value count on their own dates (activity columns). */
function tally(facts, missEv, w, mtd, asOf) {
  var t = { sales: 0, fitted: 0, scheduled: 0, missed: 0, cancelled: R.status.cancelledFrom ? 0 : null, fitDone: 0, missAppt: 0, due: 0, value: 0 };
  if (mtd) { t.current = 0; t.rollover = 0; t.noSaleDay = 0; }
  var act = { from: w.from, to: minD(w.to, asOf) };
  for (var i = 0; i < facts.length; i++) {
    var f = facts[i], inSet = mtd ? f.inPlay : inWin(f.soldOn, w);
    if (inSet) {
      t.sales++; if (t[f.st] != null) t[f.st]++;
      if (mtd) { if (f.current) t.current++; else t.rollover++; if (!f.soldOn) t.noSaleDay++; }
    }
    if (f.installed && inWin(f.fittedOn, act)) { t.fitDone++; t.value += f.charge; }
    if (f.st === 'scheduled' && inWin(f.apptOn, w)) t.due++;
  }
  for (var j = 0; j < missEv.length; j++) if (inWin(missEv[j].apptOn, w)) t.missAppt++;
  t.value = round(t.value * R.vat, 2);
  return t;
}
function hrsAhead(facts, asAt, cycleTo) {
  var h = { total: 0 }, share = {}; R.periods.leadTimeBuckets.forEach(function (b) { h[b.k] = 0; });
  facts.forEach(function (f) { if (f.st !== 'scheduled') return; var k = hrsBucket(f.apptOn, asAt, cycleTo); h.total++; if (k) h[k]++; });
  R.periods.leadTimeBuckets.forEach(function (b) { share[b.k] = h.total ? h[b.k] / h.total : null; });
  h.share = share; return h;
}

/* ---------------------------------------------------------------- model ---- */
function statusAt(row, evs, date) {
  if (!evs || !evs.length) return row.firstSeen <= date ? row.status : null;
  /* from its last status day on, the row itself is the answer: two changes on one day can undo each other, and the events
     alone cannot say which came last */
  if (row.statusOn && row.statusOn <= date) return row.status;
  var s = null; for (var i = 0; i < evs.length; i++) if (evs[i].onDate <= date) s = evs[i].to; return s;
}
/* ANY DATES (spec 089). The day a cancelled case became cancelled, as at `date`: the row's own status day, else the last
   cancelling change up to then. */
function cancelledOn(row, evs, date) {
  if (row.status === 'cancelled' && row.statusOn && row.statusOn <= date) return row.statusOn;
  var d = null; (evs || []).forEach(function (e) { if (e.to === 'cancelled' && e.onDate <= date) d = maxD(d, e.onDate); }); return d;
}
var RANGE_MAX_DAYS = 93;   // the campaign manager's limit (worker/src/range.mjs)
/** the dates a person asked for → {from, to} or {error}. An empty `to` is the newest upload; an empty `from` the start of
 *  that business month; the wrong way round is swapped; nothing runs past the newest upload. */
function rangeOf(from, to, latest) {
  var iso10 = /^\d{4}-\d{2}-\d{2}$/, a = iso10.test(from || '') ? from : null, b = iso10.test(to || '') ? to : null, x;
  if (!latest) return { error: 'No Vehicle Tracking upload has been loaded yet.' };
  if (a && b && a > b) { x = a; a = b; b = x; }
  if (a && a > latest) return { error: 'The newest Vehicle Tracking upload is ' + latest + ', so there is nothing from ' + a + ' on yet.' };
  b = minD(b || latest, latest); a = a || cycleOf(b).from;
  return dayDiff(b, a) >= RANGE_MAX_DAYS ? { error: 'Pick ' + RANGE_MAX_DAYS + ' days or fewer.' } : { from: a, to: b };
}
function rosterFor(roster, key) {
  if (Array.isArray(roster)) return roster;
  var keys = sortedKeys(roster || {}).filter(function (k) { return k <= key; });
  return keys.length ? roster[keys[keys.length - 1]] : [];
}
/* model(book, roster | rosterByCycle, {asOf, cycleKey, isDataOnlyDay, aliases}) → the VT model of one
   business month: every spec §5 column at agent / team leader / sub-campaign / lead source / floor
   for MTD, each week and each day, plus each agent's rating. */
function model(book, roster, opts) {
  opts = opts || {};
  var latest = null; for (var cn0 in book.cases) latest = maxD(latest, book.cases[cn0].lastSeen, book.cases[cn0].statusOn);
  var asOf = opts.asOf || latest, cyc = opts.cycleKey ? cycleByKey(opts.cycleKey) : cycleOf(asOf);
  asOf = minD(asOf, cyc.to);
  var rg = opts.range ? { from: opts.range.from, to: minD(opts.range.to, asOf) } : null;   // spec 089: extra windows, nothing else moves
  var DO = opts.isDataOnlyDay, ros = rosterFor(roster, cyc.key), byCode = {};
  ros.forEach(function (r) { byCode[r.code] = r; });
  var trackFrom = maxD(cyc.from, book.openingBookOn ? cyc.from : (book.openedOn ? addDays(book.openedOn, 1) : cyc.from));
  var evBy = {}; (book.events || []).forEach(function (e) { (evBy[e.caseNumber] = evBy[e.caseNumber] || []).push(e); });
  /* by day; two changes on ONE day keep their chain (the one whose `to` is the other's `from` goes first) — vt_book returns a
     day's events in to_status order, which would put a fitted unit's same-day deactivation before its fitment */
  for (var k0 in evBy) evBy[k0].sort(function (a, b) { return a.onDate < b.onDate ? -1 : a.onDate > b.onDate ? 1 : a.to === b.from ? -1 : b.to === a.from ? 1 : 0; });
  var before = addDays(cyc.from, -1), OPEN = R.status.open, facts = [], missEv = [], unmatchedNames = {};
  sortedKeys(book.cases).forEach(function (cn) {
    var row = book.cases[cn], evs = evBy[cn], st = statusAt(row, evs, asOf);
    if (!st || (row.soldOn && row.soldOn > asOf)) return;
    var code = row.sellerCb && byCode[row.sellerCb] ? row.sellerCb : (row.sellerName ? resolveSeller(row.sellerName, ros, opts.aliases).code : null);
    var a = code ? byCode[code] : null, current = !!row.soldOn && row.soldOn >= cyc.from;
    var touched = (evs || []).some(function (e) { return e.onDate >= cyc.from && e.onDate <= asOf; });
    var inPlay = current || OPEN.indexOf(statusAt(row, evs, before)) > -1 || touched || inWin(row.fittedOn, { from: cyc.from, to: asOf }) || (!evs && row.lastSeen >= cyc.from);
    var f = { cn: cn, sch: row.schedulerCb || null, code: code, tl: a ? a.tlCode : null, sub: a ? a.sub : null, lead: leadOf(row, a ? a.sub : null), st: st,
      soldOn: row.soldOn, current: current, inPlay: inPlay, fittedOn: row.fittedOn, apptOn: row.apptOn, charge: +row.chargeEx || 0,
      /* a fitment done stays done: a unit fitted and later deactivated still counts as an install on its day (R4) */
      installed: st === 'fitted' || (st === 'cancelled' && row.cancelReason === 'deactivated' && !!row.fittedOn && R.status.cancellation.fitDoneKeepsInstall) };
    if (rg) { f.canOn = st === 'cancelled' ? cancelledOn(row, evs, asOf) : null; f.basis = row.soldBasis; f.seller = row.sellerName || '(blank)'; }
    facts.push(f);
    if (!code && inPlay) unmatchedNames[row.sellerName || '(blank)'] = (unmatchedNames[row.sellerName || '(blank)'] || 0) + 1;
    (evs || []).forEach(function (e) { if (e.to === 'missed' && e.onDate <= asOf) missEv.push({ f: f, apptOn: e.apptOn }); });
  });
  var weeks = weeksOf(cyc), dates = [], hAsAt = hrsAsAt(asOf), bud = budgetFor(cyc.key), convFor = convTargetFor(cyc.key);
  for (var d = cyc.from; d <= asOf; d = addDays(d, 1)) dates.push(d);
  var wd = function (a, b) { return a && b && a <= b ? workingDaysBetween(a, b, DO) : 0; };
  var mtdWin = { from: cyc.from, to: cyc.to };
  var rgTrack = book.openingBookOn || !book.openedOn ? null : addDays(book.openedOn, 1);
  function rangeTally(fs, ev, w, days) {
    var t = tally(fs, ev, w, false, asOf); t.canDone = 0;
    fs.forEach(function (f) { if (inWin(f.canOn, w)) t.canDone++; });
    var r = rates(t, days); r.wd = days; r.from = w.from; r.to = w.to; return r;
  }
  function rangeDays(fs, ev) {
    var out = []; for (var x = rg.from; x <= rg.to; x = addDays(x, 1)) { var r = rangeTally(fs, ev, { from: x, to: x }, 0); r.d = x; out.push(r); } return out;
  }
  function windows(fs, ev, wdOf, start) {
    var W = {
      mtd: rates(tally(fs, ev, mtdWin, true, asOf), wdOf(cyc.from, asOf)),
      weeks: weeks.map(function (w) { var n = wdOf(w.from, minD(w.to, asOf)), r = rates(tally(fs, ev, w, false, asOf), n); r.k = w.k; r.from = w.from; r.to = w.to; r.wd = n; return r; }),
      days: dates.map(function (x) { var r = rates(tally(fs, ev, { from: x, to: x }, false, asOf), 0); r.d = x; return r; })
    };
    if (rg) W.range = rangeTally(fs, ev, rg, wd(maxD(rg.from, rgTrack, start), rg.to));
    return W;
  }
  var factsOf = function (pred) { return facts.filter(pred); }, evOf = function (pred) { return missEv.filter(function (e) { return pred(e.f); }); };
  var agents = ros.map(function (a) {
    var start = maxD(trackFrom, a.startDate), mine = function (f) { return f.code === a.code; }, fs = factsOf(mine);
    var W = windows(fs, evOf(mine), function (x, y) { return wd(maxD(x, start), y); }, a.startDate);
    var fb = fitBudget(bud, a.sub, a.tenure), wdays = wd(start, asOf);
    var finishRow = function (r) { r.target = a.target; r.toTarget = a.target && r.spd != null ? r.spd / a.target : null; return r; };
    W.mtd = finishRow(W.mtd); W.mtd.fitBudget = fb; W.mtd.canBudget = canBudget(bud, a.sub); W.mtd.workingDays = wdays; W.weeks.forEach(finishRow); if (rg) finishRow(W.range);
    /* the agent split by lead source: MTD (leads), and each week / day (leadWeeks / leadDays, Phase E) so the lead-source
       filter shows agent rows on Weekly and Daily too. The digest carries only the MTD split (plan §P). */
    var leads = {}, leadWeeks = {}, leadDays = {}, leadRange = {}; fs.forEach(function (f) { leads[f.lead] = 1; });
    sortedKeys(leads).forEach(function (l) { var p = function (f) { return f.code === a.code && f.lead === l; }, lf = factsOf(p), le = evOf(p);
      leads[l] = rates(tally(lf, le, mtdWin, true, asOf), wdays);
      var LW = windows(lf, le, function (x, y) { return wd(maxD(x, start), y); }, a.startDate); if (rg) leadRange[l] = finishRow(LW.range); leadWeeks[l] = LW.weeks.map(finishRow); leadDays[l] = LW.days; });
    var row = { code: a.code, name: a.name, tl: a.tl, tlCode: a.tlCode, sub: a.sub, tenure: a.tenure, role: a.role, target: a.target, startDate: a.startDate || null,
      workingDays: wdays, trackedDays: wdays, mtd: W.mtd, weeks: W.weeks, days: W.days, leads: leads, leadWeeks: leadWeeks, leadDays: leadDays };
    if (rg) { row.range = W.range; row.leadRange = leadRange; }
    /* spec 077: the VAS-fed drivers run to the VAS files' own end (vtVasInputs.through, capped at the month's end); without
       it, the pre-077 cut at the newest VT upload — byte for byte */
    /* (review 2026-12-03) the two-window fields — vasTo and the stale "waiting" reasons — exist ONLY when PULSE sent
       through; without it the rating is the pre-077 one, byte for byte */
    var hasThrough = !!(opts.vas && opts.vas.through), vasTo = hasThrough ? minD(opts.vas.through, cyc.to) : asOf;
    row.rating = rating(row, { cycleKey: cyc.key, asOf: asOf, vas: opts.vas || null, vasRow: vasOf(a.code, opts.vas, cyc.from, vasTo, W.days, asOf),
      conv: convFor, dataDays: wd(cyc.from, asOf), vasTo: hasThrough ? vasTo : null, stale: hasThrough && !!asOf && asOf < cyc.from, newestOn: asOf || null });
    row.rated = row.rating.rated;
    if (a.sub === 'scheduling') row.sched = schedStats(a.code, facts, cyc.from, asOf, weeks, dates);
    /* the Today page (owner 2026-12-02), decided here beside the card it is read off. daysTotal is the agent's own
       working days from their start to the cycle's end — the same count the daily target is multiplied out over. */
    /* THE COMMISSION'S SALES A DAY IS OVER DAYS WORKED (rule commission.spdDays, spec 080 I1): the workbook's SPD is
       sales per dialling day, so a working day the attendance register shows the agent did NOT work (on leave, absent:
       no activity) leaves the denominator. A day the register does not cover yet counts as worked, as before — never a
       guess that would raise the figure. Scoring keeps mtd.spd (rule spd) untouched; only the calculator reads these. */
    var regW = registerOf(a.code, opts.vas, maxD(cyc.from, start), asOf), off = 0;
    if (R.commission.spdDays === 'worked' && regW) regW.forEach(function (r) { if (wd(r.d, r.d) === 1 && !(+r.act > 0)) off++; });
    W.mtd.daysOff = regW ? off : null;
    W.mtd.workedDays = Math.max(0, wdays - off);
    W.mtd.commSpd = W.mtd.workedDays > 0 ? (W.mtd.current || 0) / W.mtd.workedDays : null;
    var cm = vtCommFor(cyc.key), cp = vtCommPlan(a.sub, a.tenure);
    row.today = todayFor(row, { daysTotal: wd(start, cyc.to), register: registerOf(a.code, opts.vas, cyc.from, asOf), registerAll: registerOf(a.code, opts.vas, cyc.from, cyc.to),
      evals: ((opts.vas && opts.vas.evals) || {})[a.code] || [], targets: (opts.vas && opts.vas.targets) || {}, fitBudget: fb,
      floor: cp && cm.premiumFloor.plans.indexOf(cp) > -1 ? cm.premiumFloor.penaltyUnder : null,
      windowFrom: maxD(cyc.from, start), windowTo: asOf, stale: !!asOf && asOf < cyc.from, schedSheet: cm.sched || null });
    return row;
  });
  /* aggregates: sums of counts, rates = ratios of sums; % to target = Σ current of targeted agents ÷ Σ (target × their working days) */
  function agg(pred, members, extra) {
    var fs = factsOf(pred), W = windows(fs, evOf(pred), wd);
    var tg = members.filter(function (m) { return m.target > 0; });
    W.mtd.target = tg.length ? round(tg.reduce(function (s, m) { return s + m.target; }, 0), 2) : null;
    var den = tg.reduce(function (s, m) { return s + m.target * m.workingDays; }, 0);
    W.mtd.toTarget = den > 0 ? tg.reduce(function (s, m) { return s + (m.mtd.current || 0); }, 0) / den : null;
    W.weeks.forEach(function (w, i) { var dn = tg.reduce(function (s, m) { return s + m.target * m.weeks[i].wd; }, 0);
      w.target = W.mtd.target; w.toTarget = dn > 0 ? tg.reduce(function (s, m) { return s + m.weeks[i].sales; }, 0) / dn : null; });
    if (rg) {
      var rn = tg.reduce(function (s, m) { return s + m.target * m.range.wd; }, 0);
      W.range.target = W.mtd.target; W.range.toTarget = rn > 0 ? tg.reduce(function (s, m) { return s + m.range.sales; }, 0) / rn : null;
      W.rangeDays = rangeDays(fs, evOf(pred));
    }
    W.hrsAhead = hrsAhead(fs, hAsAt, cyc.to);
    var subs = union(members.map(function (m) { return m.sub; }));
    W.mtd.canBudget = canBudget(bud, extra.sub || (subs.length === 1 ? subs[0] : '*'));
    for (var k in extra) W[k] = extra[k];
    return W;
  }
  var tls = {}; agents.forEach(function (a) { if (a.tlCode) (tls[a.tlCode] = tls[a.tlCode] || []).push(a); });
  var tlAgg = sortedKeys(tls).map(function (t) { var m = tls[t], codes = m.map(function (x) { return x.code; });
    return agg(function (f) { return codes.indexOf(f.code) > -1; }, m, { tlCode: t, tl: m[0].tl, subs: union(m.map(function (x) { return x.sub; })), agents: codes }); });
  var subAgg = {}; Object.keys(R.teams.keys).forEach(function (k) { var s = R.teams.keys[k];
    subAgg[s] = agg(function (f) { return f.sub === s; }, agents.filter(function (a) { return a.sub === s; }), { sub: s }); });
  var leadAgg = {}, lk = {}; facts.forEach(function (f) { lk[f.lead] = 1; });
  sortedKeys(lk).forEach(function (l) { leadAgg[l] = agg(function (f) { return f.lead === l; }, [], { lead: l, label: R.leadSources.labels[l] || l }); });
  Object.keys(R.leadSources.groups).forEach(function (g) { var mem = R.leadSources.groups[g];
    if (mem.length > 1 && !leadAgg[g]) leadAgg[g] = agg(function (f) { return mem.indexOf(f.lead) > -1; }, [], { lead: g, label: R.leadSources.labels[g] || g, members: mem }); });
  var floor = agg(function () { return true; }, agents, {});
  floor.unmatched = { sellers: Object.keys(unmatchedNames).length, cases: Object.keys(unmatchedNames).reduce(function (s, n) { return s + unmatchedNames[n]; }, 0), names: sortedKeys(unmatchedNames) };
  /* STALE (spec 075, FR-017): the newest upload is dated before this business month began, so nothing in the month
     has been uploaded. Every page says so in words instead of painting the empty month as zeros, and prints no window
     whose end precedes its start (the owner's screenshot read "26 Nov – 10 Nov"). */
  var period = { key: cyc.key, from: cyc.from, to: cyc.to, asOf: asOf, hrsAsAt: hAsAt, stale: !!asOf && asOf < cyc.from, newestOn: asOf || null };
  var range = null;
  if (rg) {
    var lost = factsOf(function (f) { return !f.code; }), soldIn = facts.filter(function (f) { return inWin(f.soldOn, rg); }), names = {};
    lost.forEach(function (f) { if (inWin(f.soldOn, rg) || inWin(f.canOn, rg) || (f.installed && inWin(f.fittedOn, rg))) names[f.seller] = 1; });
    range = { from: rg.from, to: rg.to, gaps: opts.receipts ? uploadGaps(opts.receipts, { period: { from: rg.from, asOf: rg.to } }, DO) : null,
      undated: soldIn.filter(function (f) { return f.basis === R.saleDay.basis; }).length,
      inactiveTo: newestReceipt(opts.receipts, 'bi_inactive'),
      unmatched: { sellers: Object.keys(names).length, w: rangeTally(lost, evOf(function (f) { return !f.code; }), rg, 0) } };
  }
  var out = {
    period: period, gaps: opts.receipts ? uploadGaps(opts.receipts, { period: period }, DO) : null,
    workingDays: wd(cyc.from, cyc.to), workingDaysElapsed: wd(trackFrom, asOf), trackFrom: trackFrom,
    weeks: weeks, dates: dates, agents: agents,
    notRated: agents.filter(function (a) { return !a.rated; }).map(function (a) { return { code: a.code, name: a.name, tl: a.tl, tlCode: a.tlCode, sub: a.sub, why: a.rating.why }; }),
    tlAgg: tlAgg, subAgg: subAgg, leadAgg: leadAgg, floor: floor,
    budgets: bud ? { cycle: bud.cycle, fitment: bud.b.fitment, missed: bud.b.missed, cancelled: bud.b.cancelled, hrsShare: bud.b.hrsShare, spd: bud.b.spd } : null
  };
  if (range) out.range = range;
  return out;
}

/* THE UPLOAD GAP (moved here from the page in Phase E, so the digest carries it to Agent Analytics): every working day
   (the engine's calendar) from the first committed upload — or the business month's start — to the figures' date on which
   a daily file was not committed. No file carries a sale date (A5), so a sale first seen on a later upload is counted on
   that later day; this says which days. receipts: vt_uploads rows {kind, state, extract_on}. The two daily files are BI
   Active and Scheduled & Missed until the first BI Inactive, then BI Active and BI Inactive (spec 087 R8). */
var GAP_KINDS = { bi_fitted: 'BI Active Fitted', sched_missed: 'Scheduled & Missed', bi_inactive: 'BI Inactive' };
function uploadGaps(receipts, M, isDataOnlyDay) {
  var have = { bi_fitted: {}, sched_missed: {}, bi_inactive: {} }, first = null, out = [], since = null;
  (receipts || []).forEach(function (u) { if (!u || u.state !== 'committed' || !have[u.kind]) return; if (u.kind === 'bi_inactive') since = minD(since, u.extract_on); have[u.kind][u.extract_on] = 1; if (!first || u.extract_on < first) first = u.extract_on; });
  if (!first || !M || !M.period || !M.period.asOf) return out;
  for (var d = maxD(first, M.period.from); d <= M.period.asOf; d = addDays(d, 1)) {
    if (!isWorkingDay(d, isDataOnlyDay)) continue;
    var miss = ['bi_fitted', since && d >= since ? 'bi_inactive' : 'sched_missed'].filter(function (k) { return !have[k][d]; }).map(function (k) { return GAP_KINDS[k]; });
    if (miss.length) out.push({ date: d, missing: miss });
  }
  return out;
}

/* ---------------------------------------------------------------- rating (spec §6) ---- */
function bandOf(score) { if (score == null) return null; var B = R.rating.bands; for (var i = 0; i < B.length; i++) if (score >= B[i].min) return B[i]; return B[B.length - 1]; }
/* ONE AGENT'S VAS-SIDE MEASURES (spec 074). opts.vas comes from PULSE — the same stores the VAS card reads, keyed by CB:
     days  {CB: [{d, emp, act, talk}]}  the agent-day rows PULSE derives with attWeight / dataOnlyDay / excusedShare and the
                                        dialler rule (act = talk > 0); talk in MINUTES (PULSE converts)
     evals {CB: [{d, s, fail}]}          QA evaluations dated on the call
     leads {CB: n} | null                unique leads dialled this business month (vt_dialled_leads); null = not loaded
     targets {targetAch, qa, talk, attendance}, convMinDataDays   — the VAS rule book's own, passed in, never copied
   Worked sessions = the agent's last windowSessions days with act > 0 in the cycle; scheduled shifts = the last
   windowSessions days with emp > 0 (the VAS rule: attendance over worked days is 100 % by definition). */
/* SPEC 077 (owner 2026-12-03: "talk time, qa and attendance whats uploaded for vas … the fitment you will get from the vt
   uploads"): `asOf` here is the end of the VAS rows (model() passes the VAS files' own end, vtVasInputs.through); `vtTo` is
   the end of the VT files (default `asOf`, the pre-077 call). `ta` = the worked sessions on days the VT files cover — the
   only sessions whose sales were uploaded, so Target Achievement never divides by sessions with no sales on record. */
function vasOf(code, V, from, asOf, days, vtTo) {
  if (!V || !V.days) return null;
  var N = R.rating.windowSessions, rows = (V.days[code] || []).filter(function (r) { return r && r.d >= from && r.d <= asOf; })
    .sort(function (x, y) { return x.d < y.d ? -1 : x.d > y.d ? 1 : 0; });
  var worked = rows.filter(function (r) { return +r.act > 0; }).slice(-N), sched = rows.filter(function (r) { return +r.emp > 0; }).slice(-N);
  var on = {}, salesOn = {}; worked.forEach(function (r) { on[r.d] = 1; });
  (days || []).forEach(function (r) { salesOn[r.d] = r.sales || 0; });
  var vtEnd = vtTo || asOf, taRows = rows.filter(function (r) { return +r.act > 0 && r.d <= vtEnd; }).slice(-N);
  var ev = ((V.evals || {})[code] || []).filter(function (e) { return e && on[e.d] && typeof e.s === 'number'; });
  var talk = worked.reduce(function (t, r) { return t + (+r.talk || 0); }, 0), actW = worked.reduce(function (t, r) { return t + (+r.act || 0); }, 0);
  return { sessions: worked.map(function (r) { return r.d; }), n: worked.length,
    sales: worked.reduce(function (t, r) { return t + (salesOn[r.d] || 0); }, 0),
    ta: { n: taRows.length, sales: taRows.reduce(function (t, r) { return t + (salesOn[r.d] || 0); }, 0) },
    qa: { v: ev.length ? ev.reduce(function (t, e) { return t + e.s; }, 0) / ev.length : null, n: ev.length, fails: ev.filter(function (e) { return !!e.fail; }).length },
    talkMin: actW > 0 ? talk / actW : null,
    act: sched.reduce(function (t, r) { return t + (+r.act || 0); }, 0), emp: sched.reduce(function (t, r) { return t + (+r.emp || 0); }, 0),
    leads: V.leads ? (V.leads[code] == null ? 0 : +V.leads[code]) : null };
}
/* one driver's inputs: value (scored when there is evidence), shown (the figure painted when it is not scored), target,
   why (in words, when unmeasured), window. Every absence is null, never a nought. */
/* SPEC 077: the drivers that need the Vehicle Tracking files (sales, fitments) wait IN WORDS when those files have not reached
   the business month (period stale) — never a value read off a month with no VT data, never a nought. */
var VT_FILE_DRIVERS = ['fitRate', 'targetAch', 'conv'];
/* spec 080: Scheduling makes no sales of its own — its sales drivers are unmeasured, in words, never a nought */
function noOwnSales(a) { return (R.rating.noOwnSales || []).indexOf(a && a.sub) > -1; }
function driverInputs(k, a, bud, ctx) {
  ctx = ctx || {};
  if (noOwnSales(a) && VT_FILE_DRIVERS.indexOf(k) > -1) return { value: null, target: null, evidence: false, window: k === 'targetAch' ? 'sessions' : 'month', why: 'a scheduler makes no sales of their own', noSales: true };
  var x = driverInputs0(k, a, bud, ctx);
  if (ctx.stale && !x.evidence && VT_FILE_DRIVERS.indexOf(k) > -1)
    x = Object.assign({}, x, { value: null, shown: undefined, why: 'waiting for the Vehicle Tracking uploads' + (ctx.newestOn ? ' (newest ' + short(ctx.newestOn) + ')' : '') });
  return x;
}
function driverInputs0(k, a, bud, ctx) {
  var m = a.mtd || {}, G = R.rating, hasT = a.target > 0, days = (a.trackedDays || 0) >= G.minTrackedDays, cases = (m.sales || 0) >= G.minCases;
  var V = ctx.vasRow || null, T = (ctx.vas && ctx.vas.targets) || {}, tv = function (x) { return typeof x === 'number' && x > 0 ? x : null; };
  if (k === 'fitRate') { var fb = fitBudget(bud, a.sub, a.tenure);
    return { value: m.fitRate, target: fb, evidence: cases && fb != null, window: 'month', why: !cases ? 'fewer than ' + G.minCases + ' sales in play' : fb == null ? 'no fitment budget' : null }; }
  if (k === 'targetAch') {
    var tT = tv(T.targetAch) || 100;
    /* spec 077: V.ta = the worked sessions on days the VT files cover (equal to V's own sessions on a pre-077 call) */
    if (V && V.ta) {
      if (V.ta.n > 0) return { value: hasT ? V.ta.sales / (a.target * V.ta.n) * 100 : null, target: tT, evidence: hasT, window: 'sessions', why: !hasT ? 'no target' : null };
      if (ctx.stale) return { value: null, target: tT, evidence: false, window: 'sessions', why: 'no worked session the Vehicle Tracking files cover' };
    } else if (V && V.n > 0) return { value: hasT ? V.sales / (a.target * V.n) * 100 : null, target: tT, evidence: hasT, window: 'sessions', why: !hasT ? 'no target' : null };
    return { value: hasT && m.spd != null ? m.spd / a.target * 100 : null, target: tT, evidence: hasT && days, window: 'month',
      why: !hasT ? 'no target' : !days ? 'fewer than ' + G.minTrackedDays + ' tracked working days' : null };
  }
  if (k === 'qa') return { value: V && V.qa.n ? V.qa.v : null, target: tv(T.qa), evidence: !!(V && V.qa.n), window: 'sessions',
    why: !V ? 'no QA data loaded' : !V.n ? 'no worked session yet this month' : !V.qa.n ? 'no QA evaluation on your last worked sessions' : tv(T.qa) == null ? 'no QA target' : null };
  if (k === 'talk') return { value: V && V.n ? V.talkMin : null, target: tv(T.talk), evidence: !!(V && V.n), window: 'sessions',
    why: !V ? 'no dialler data loaded' : !V.n ? 'no worked session yet this month' : null };
  if (k === 'attendance') return { value: V && V.emp > 0 ? V.act / V.emp * 100 : null, target: tv(T.attendance), evidence: !!(V && V.emp > 0), window: 'shifts',
    why: !V ? 'no attendance register loaded' : !(V.emp > 0) ? 'no scheduled shift yet this month' : null };
  if (k === 'conv') {
    var ct = ctx.conv || null, L = V ? V.leads : null, ps = m.current || 0, minD = +((ctx.vas && ctx.vas.convMinDataDays)) || 5;
    if (L == null) return { value: null, target: ct ? ct.v : null, evidence: false, window: 'month', why: 'no dialled leads loaded' };
    if (!L) return { value: null, target: ct ? ct.v : null, evidence: false, window: 'month', why: 'no leads dialled this month' };
    if (ps > L) return { value: null, target: ct ? ct.v : null, evidence: false, window: 'month', why: 'more sales (' + ps + ') than leads dialled (' + L + ') — conversion cannot be read this month' };
    var v = ps / L * 100;
    if ((ctx.dataDays || 0) < minD) return { value: null, shown: v, target: ct ? ct.v : null, evidence: false, window: 'month', why: 'scored from the month\'s ' + ordinal(minD) + ' working day, when it means something' };
    if (!ct) return { value: null, shown: v, target: null, evidence: false, window: 'month', why: 'no VT conversion target has been set for this month' };
    return { value: v, target: ct.v, evidence: true, window: 'month', why: null };
  }
  if (k === 'missRate') { var mb = missBudget(bud, a.sub); return { value: m.missRate, target: mb, evidence: cases && mb != null, why: !cases ? 'fewer than ' + G.minCases + ' sales in play' : mb == null ? 'no missed budget' : null }; }
  var fb2 = fitBudget(bud, a.sub, a.tenure), t = hasT && fb2 != null ? round(a.target * (a.workingDays || 0) * fb2, 3) : null;
  return { value: m.fitDone, target: t, evidence: t != null && t > 0 && days, why: !hasT ? 'no target' : fb2 == null ? 'no fitment budget' : !days ? 'fewer than ' + G.minTrackedDays + ' tracked working days' : null };
}
/* the unscored figures the card shows under its driver rows (vt-1.2): missed and cancelled beside their budgets and the
   fitments done. Carried, never scored — a missed or cancelled sale already lowers Fitment Rate, once. */
function ratingInfo(a, bud) {
  var m = a.mtd || {}, o = {};
  R.rating.info.forEach(function (k) { o[k] = k === 'missBudget' ? missBudget(bud, a.sub) : k === 'canBudget' ? canBudget(bud, a.sub) : (m[k] == null ? null : m[k]); });
  return o;
}
/* rating(agentRow, {cycleKey, asOf, drivers?, vas?, vasRow?, conv?, dataDays?}) — vt-2.0: the VAS composite's drivers with
   GWP replaced by Fitment Rate, scored by CompositeCore.score (points start at half of target, unmeasured drivers
   renormalise), effective weights published (FR-042), no penalties, no ranking. model() supplies vas / vasRow / conv /
   dataDays; ctx.drivers replaces the rule book's driver list (tests only: it keeps the lower-is-better path exercised). */
/* driversFor(cycleKey) — THE WEIGHTS A CYCLE IS SCORED ON (spec 083). rating.drivers carries the current weights; a cycle
   at or before a rating.weightsByCycle[].through keeps that entry's weights (the first such entry wins), so the tick's
   republish of a closed cycle never moves a published score. Only w changes: labels, windows and notes are the drivers'. */
function driversFor(cycleKey) {
  var D = R.rating.drivers, set = null;
  (R.rating.weightsByCycle || []).forEach(function (x) { if (!set && cycleKey && cycleKey <= x.through) set = x; });
  return D.map(function (d) { var o = shallowD(d); if (set && set.w[d.k] != null) o.w = set.w[d.k]; return o; });
}
function shallowD(d) { var o = {}; for (var k in d) o[k] = d[k]; return o; }
function rating(a, ctx) {
  var G = R.rating, F = G.floor, cyc = cycleByKey(ctx.cycleKey), bud = budgetFor(ctx.cycleKey), DRV = ctx.drivers || driversFor(ctx.cycleKey);
  if (!('conv' in ctx)) ctx = Object.assign({}, ctx, { conv: convTargetFor(ctx.cycleKey) });
  var base = { rated: false, why: null, score: null, adj: null, band: null, nextBand: null, parts: [], weightScored: 0, unmeasured: [], weakest: null, onTarget: null, measuredCount: 0,
    window: { from: cyc.from, to: ctx.asOf || null, vasTo: ctx.vasTo != null ? ctx.vasTo : undefined, sessions: ctx.vasRow ? ctx.vasRow.sessions : null }, budgetCycle: bud ? bud.cycle : null,
    convTargetCycle: ctx.conv ? ctx.conv.cycle : null, info: ratingInfo(a, bud) };
  if (ctx.vasRow) base.info.qaFails = ctx.vasRow.qa.fails;
  if (R.teams.notRated.indexOf(a.sub) > -1) { base.why = 'scheduling'; return base; }
  /* spec 080: a sub-campaign that makes no sales of its own (Scheduling) is rated on the drivers it does have — the
     minimum-sales gate would hold it at "not rated" for ever; with none of its drivers measured it is still nodata (below) */
  if (!noOwnSales(a) && ((a.mtd || {}).sales || 0) < G.minInPlayToRate) { base.why = 'nodata'; return base; }
  var X = DRV.map(function (d) { return driverInputs(d.k, a, bud, ctx); }), mm = {}, tt = {}, shownFor = {}, shownNote = {};
  DRV.forEach(function (d, i) { var x = X[i];
    if (d.dir === 'lower') { mm[d.k] = x.evidence && x.value != null && x.target != null ? (x.value === 0 ? 1 : x.target / x.value) : null; tt[d.k] = 1; }
    else { mm[d.k] = x.evidence ? x.value : null; tt[d.k] = x.target; }
    if (x.shown != null) { shownFor[d.k] = x.shown; shownNote[d.k] = x.why; } });
  var C = CC.score({ drivers: DRV, floor: F, bands: G.bands }, mm, tt, { shownFor: shownFor, shownNote: shownNote, penalty: 0, cxPoints: 0 });
  var parts = DRV.map(function (d, i) {
    var x = X[i], c = C.parts[i], v = x.value != null ? x.value : (x.shown != null ? x.shown : null), t = x.target, att = null;
    if (v != null && t != null) att = d.dir === 'lower' ? (v === 0 ? 1 : clamp01(t / v)) : (t > 0 ? clamp01(v / t) : null);
    return { k: d.k, label: d.label, w: d.w, dir: d.dir, window: x.window || null, value: v, target: t, measured: c.measured, shown: true, att: att,
      points: c.measured ? c.points : null, shownOnly: !c.measured && x.shown != null,
      onTarget: v == null || t == null ? null : d.dir === 'lower' ? v <= t : v >= t, note: d.note, why: c.measured ? null : (x.why || 'no value yet'),
      noSales: x.noSales ? true : undefined };
  });
  var ws = C.weightScored;
  parts.forEach(function (p) { p.weff = p.measured ? round(p.w / ws * 100, 1) : null; p.pointsEff = p.measured ? round(p.points * 100 / ws, 1) : null;
    p.available = p.measured ? round(p.weff - p.pointsEff, 1) : null; });
  base.parts = parts; base.weightScored = ws; base.unmeasured = parts.filter(function (p) { return !p.measured; }).map(function (p) { return p.k; });
  if (!ws) { base.why = 'nodata'; return base; }
  var B = G.bands, band = bandOf(C.score), i = B.indexOf(band);
  base.rated = true; base.score = C.score; base.adj = C.adj; base.band = C.band;
  base.nextBand = i > 0 ? { label: B[i - 1].label, min: B[i - 1].min, gap: round(B[i - 1].min - C.score, 1) } : null;
  var best = null; parts.forEach(function (p) { if (p.measured && (!best || p.available > best.available)) best = p; });
  base.weakest = best ? best.k : null;
  base.onTarget = parts.filter(function (p) { return p.measured && p.onTarget; }).length; base.measuredCount = parts.filter(function (p) { return p.measured; }).length;   // the card's "n of your m drivers" (Phase E)
  return base;
}

/* ---------------------------------------------------------------- today (owner 2026-12-02) ----
 * The VT agent's Today page — "build it out like the vas today". The VAS Today is decided in the Worker
 * (worker/src/drill.mjs) and painted by agent/index.html; for VT the engine decides it here and it travels on the
 * agent's row as `today`, so vt-view.js paints and decides nothing.
 *
 * ONE NUMBER, ONE VERDICT. A tile's verdict is READ OFF the rating card the agent sees directly beneath it — the
 * same value, the same target, the same rating.floor — never banded a second way, so a tile can never say ON TRACK
 * over a card that gives the driver no points. ON TRACK = on target; WATCH = short but at or above the floor (still
 * earning); FOCUS = under the floor (earning nothing); NO DATA = unmeasured or no target.
 *
 * Sessions are WORKED days from the attendance register (act > 0), exactly the days the card's last-five windows use;
 * with no register loaded the last session and momentum are null — an unknown, never a run of noughts. */
/* the four Today tiles that come from the VT uploads (the rest come from the VAS register and QA evaluations) */
var CASE_TILES = ['targetAch', 'fitted', 'fitRate', 'avgPremium'];
function shallow(o) { var r = {}; for (var k in o) r[k] = o[k]; return r; }
/* withPrevious(live, prev) — THE KPIs READ WHILE THE VT UPLOADS ARE BEHIND (owner 2026-12-02: "the kpi need to read on
   the VT today as well"). When the live business month is stale (its newest upload predates it), its four sales and
   fitment tiles have nothing in the month to read; each agent then carries the business month JUST CLOSED, exactly as
   that month published them, with its own dates so the page labels them "<month> (final)". QA and Attendance stay the
   live month's (they read the register). A month with its own uploads is returned untouched. Pure: the inputs are
   never changed. The publisher calls it with the two digests it has just built. */
function withPrevious(live, prev) {
  if (!live || !live.period || !live.period.stale || !prev || !prev.period || !prev.agents) return live;
  var byCode = {};
  prev.agents.forEach(function (a) { if (a && a.code && a.today && a.today.tiles) byCode[a.code] = a; });
  var out = shallow(live);
  out.agents = (live.agents || []).map(function (a) {
    var p = a && byCode[a.code];
    if (!a || !a.today || !p) return a;
    var b = shallow(a), t = shallow(a.today);
    t.prev = { key: prev.period.key, from: prev.period.from, to: prev.period.to, asOf: prev.period.asOf || null,
      tiles: p.today.tiles.filter(function (x) { return CASE_TILES.indexOf(x.k) > -1; }) };
    b.today = t;
    return b;
  });
  return out;
}
/* 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st (spec 075 — the conversion reason read "the month's 1th working day") */
function ordinal(n) {
  var v = Math.abs(Math.round(+n)), t = v % 100, u = v % 10;
  return v + (t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th');
}
function tileStatus(p, floor) {
  if (!p || p.value == null || p.target == null || p.att == null) return 'none';
  if (p.onTarget) return 'pass';
  return p.att >= floor ? 'watch' : 'focus';
}
/* the agent's own register rows for the cycle so far, oldest → newest; null when no register is loaded at all */
function registerOf(code, V, from, asOf) {
  if (!V || !V.days) return null;
  return (V.days[code] || []).filter(function (r) { return r && r.d >= from && r.d <= asOf; })
    .sort(function (x, y) { return x.d < y.d ? -1 : x.d > y.d ? 1 : 0; });
}
function todayFor(row, ctx) {
  ctx = ctx || {};
  var T = R.today, H = T.tlHelp, F = R.rating.floor, m = row.mtd || {}, tgt = row.target > 0 ? row.target : null;
  var salesOn = {}; (row.days || []).forEach(function (r) { if (r && r.d) salesOn[r.d] = r.sales || 0; });
  var reg = ctx.register || null;
  var worked = reg ? reg.filter(function (r) { return +r.act > 0; }).map(function (r) { return { d: r.d, s: salesOn[r.d] || 0 }; }) : null;
  var sched = reg ? reg.filter(function (r) { return +r.emp > 0; }) : null;
  var lastW = worked ? worked.slice(-H.ofLast) : [], lastS = sched ? sched.slice(-H.ofLast) : [];
  /* SALES MADE THIS BUSINESS MONTH — mtd.current, the very count rates() turns into sales a day and so into Target
     Achievement. mtd.sales also holds ROLLOVER (sold in an earlier month, still in play), which belongs to Fitment Rate
     and not to the target; using it here put "29 of 71.5 sales" beside "35 % of target" on one card (first build,
     caught in the browser check). One count, so the number, the strip and the percentage always agree. */
  var sales = m.current != null ? m.current : (m.sales || 0), daysDone = row.workingDays || 0, daysTotal = ctx.daysTotal != null ? ctx.daysTotal : null;
  var daysLeft = daysTotal != null ? Math.max(0, daysTotal - daysDone) : null;
  var monthTarget = tgt != null && daysTotal != null ? round(tgt * daysTotal, 1) : null;
  var need = monthTarget != null ? Math.max(0, round(monthTarget - sales, 1)) : null;
  var perDay = need != null && need > 0 && daysLeft > 0 ? Math.ceil(need / daysLeft) : null;

  /* TILES v2 — MONTH TO DATE, LIKE VAS TODAY (spec 075; owner 2026-12-02: "today is not showing the kpi and today needs
     to be like vas"). The 2 Dec build read each tile off the rating card, whose Target Achievement, QA and Talk windows
     are the last five worked days — so on a month's first days five of six tiles were dashes. VAS Today's tiles are the
     month so far and carry a value from day one; the rating card keeps its own windows (CLAUDE.md NN12: two windows,
     both true). The set is the VAS set with its money tiles swapped for VT's: Fitments done for Premium written,
     Average premium (per unit fitted, VAT included, against the commission sheet's floor) for Average sale.
     A tile with no figure says why and shows none; a figure with no target is "shown, not scored". */
  var TG = ctx.targets || {}, tv = function (x) { return typeof x === 'number' && x > 0 ? x : null; };
  /* QA AND ATTENDANCE READ THE REGISTER TO ITS OWN NEWEST DAY (owner 2026-12-02: "the kpi need to read on the VT
     today"). They come from the attendance register and the QA evaluations, which VAS loads daily — not from the VT
     uploads — so a VT case book that is behind must not hide them. `register` stops at the VT case date because the
     sessions and momentum need that day's SALES; `registerAll` runs to the end of the business month. */
  var regAll = ctx.registerAll || reg;
  var hasDays = daysDone > 0, fb = ctx.fitBudget != null ? ctx.fitBudget : null, workedOn = {};
  (regAll || []).forEach(function (r) { if (+r.act > 0) workedOn[r.d] = 1; });
  var ev = (ctx.evals || []).filter(function (e) { return e && typeof e.s === 'number' && workedOn[e.d]; });
  var emp = (regAll || []).reduce(function (t, r) { return t + (+r.emp || 0); }, 0), att = (regAll || []).reduce(function (t, r) { return t + (+r.act || 0); }, 0);
  var lastSAll = regAll ? regAll.filter(function (r) { return +r.emp > 0; }).slice(-H.ofLast) : [];
  var regNewest = regAll && regAll.length ? regAll[regAll.length - 1].d : null;
  var noReg = 'no attendance register has reached this month yet';
  var spec = {
    targetAch: { unit: 'pct', v: tgt != null && hasDays && m.toTarget != null ? m.toTarget * 100 : null, t: tv(TG.targetAch) || 100,
      why: tgt == null ? 'no daily target on the Agent List' : !hasDays ? 'no working day is counted yet this business month' : 'no sales a day yet' },
    fitted: { unit: 'count', v: hasDays ? (m.fitDone || 0) : null, t: tgt != null && hasDays && fb != null ? round(tgt * daysDone * fb, 1) : null,
      why: 'no working day is counted yet this business month' },
    fitRate: { unit: 'pct', v: m.sales > 0 && m.fitRate != null ? m.fitRate * 100 : null, t: fb != null ? fb * 100 : null,
      why: 'no sale is in play yet this business month' },
    avgPremium: { unit: 'rand', v: m.fitDone > 0 ? m.value / m.fitDone : null, t: ctx.floor != null ? ctx.floor : null,
      why: 'no unit is fitted yet this business month', binary: T.binaryFloor.indexOf('avgPremium') > -1 },
    qa: { unit: 'pct', v: ev.length ? ev.reduce(function (t, e) { return t + e.s; }, 0) / ev.length : null, t: tv(TG.qa),
      why: !regAll ? noReg : 'no evaluated call on a worked day yet this business month' },
    attendance: { unit: 'pct', v: emp > 0 ? att / emp * 100 : null, t: tv(TG.attendance),
      why: !regAll ? noReg : 'no scheduled shift yet this business month' }
  };
  /* A STALE MONTH (spec 075 US3): the newest upload predates the business month, so nothing in it has been uploaded.
     What the model still holds is ROLLOVER — sales from earlier months still in play — and painting that as this
     month's Fitment rate put "0 %, FOCUS" on the owner's screen. Every tile is NO DATA with the reason instead. */
  /* SPEC 080 — A SCHEDULER'S TODAY (owner on CB112's page: "there is all 0"). They make no sales, so every sales tile
     could only read 0 or no data. Their tiles are their own month off the Schedulers Data (row.sched): cases scheduled
     against the Scheduling sheet's FIRST-bracket pace, fitted, the fitment rate on them against the sheet's 80 % bonus
     bar, and cancelled (shown) — beside QA and Attendance. Their number and tracking are in scheduled cases against the
     sheet's brackets. With no Schedulers Data for the month, those wait in words — never a 0. */
  var SC = noOwnSales(row) ? (row.sched || { loaded: false }) : null, SS = ctx.schedSheet || null;
  var waitSD = 'waiting for the Schedulers Data upload for this business month';
  var pace0 = SS && SS.brackets && SS.brackets[0] ? SS.brackets[0].perDay : null;
  if (SC) {
    spec.scheduled = { unit: 'count', v: SC.loaded ? SC.scheduled : null, t: SC.loaded && hasDays && pace0 != null ? pace0 * daysDone : null, why: waitSD };
    spec.schedFitted = { unit: 'count', v: SC.loaded ? SC.fitted : null, t: null, why: waitSD };
    spec.schedFitRate = { unit: 'pct', v: SC.loaded && SC.fitRate != null ? SC.fitRate * 100 : null, t: SS && SS.bonus ? SS.bonus.atLeast * 100 : null,
      why: SC.loaded ? 'none of your scheduled cases has an outcome yet' : waitSD };
    spec.schedCanRate = { unit: 'pct', v: SC.loaded && SC.canRate != null ? SC.canRate * 100 : null, t: null,
      why: SC.loaded ? 'none of your scheduled cases has an outcome yet' : waitSD };
    /* owner, 8 Dec: "add talk time to the score and remove the ones that are not there". Talk Time is a third of a
       scheduler's score, so it gets its tile (month to date: dialler minutes per worked day against the VAS talk target),
       and the four booking tiles are drawn only once the month's Schedulers Data is in — until then they could only
       be dashes (the number card says what they wait for, once). */
    var wd = (regAll || []).filter(function (r) { return +r.act > 0; }), wAct = wd.reduce(function (t, r) { return t + (+r.act || 0); }, 0);
    spec.talk = { unit: 'min', v: wAct > 0 ? wd.reduce(function (t, r) { return t + (+r.talk || 0); }, 0) / wAct : null, t: tv(TG.talk),
      why: !regAll ? noReg : 'no worked day yet this business month' };
  }
  if (ctx.stale) CASE_TILES.forEach(function (k) { spec[k].v = null; spec[k].why = 'nothing uploaded for this business month yet'; });   // QA and Attendance are the register's, not the VT uploads'
  var verdict = function (v, t, binary) {
    if (v == null) return 'none';
    if (t == null) return 'shown';
    if (v >= t) return 'pass';
    return binary ? 'focus' : (t > 0 && v / t >= F ? 'watch' : 'focus');
  };
  var salesBelow = tgt != null ? lastW.filter(function (x) { return x.s < tgt; }).length : null;
  var paceHard = perDay != null && (m.spd > 0 ? perDay > H.paceMultiple * m.spd : true);
  var SCHED_KEYS = { scheduled: 1, schedFitted: 1, schedFitRate: 1, schedCanRate: 1 };
  var tiles = (SC ? (T.schedTiles || T.tiles).filter(function (k) { return SC.loaded || !SCHED_KEYS[k]; }) : T.tiles).map(function (k) {
    var s = spec[k], st = verdict(s.v, s.t, s.binary), attn = st === 'watch' || st === 'focus', why = null, below = null, of = null;
    if (k === 'targetAch' || k === 'fitted') {
      if (salesBelow != null) { below = salesBelow; of = lastW.length; }
      why = below != null && below >= H.sessionsBelow ? { rule: 'sessions', below: below, of: of } : paceHard ? { rule: 'pace' } : null;
    } else if (k === 'attendance') {
      below = lastSAll.filter(function (r) { return +r.act < +r.emp; }).length; of = lastSAll.length;
      why = below >= H.sessionsBelow ? { rule: 'sessions', below: below, of: of } : null;
    } else if (st === 'focus' && (H.alwaysOnFocus.indexOf(k) > -1 || H.onFocus.indexOf(k) > -1)) {
      why = { rule: H.alwaysOnFocus.indexOf(k) > -1 ? k : 'focus' };
    }
    var tl = attn && !!why;
    return { k: k, unit: s.unit, status: st, value: s.v, target: s.t, why: st === 'none' ? s.why : null,
      below: below, of: of, tlHelp: tl, help: tl ? why : null, topic: T.topics[k] || null, action: attn ? (T.actions[k] || null) : null };
  });
  var winFrom = ctx.windowFrom || null, winTo = ctx.windowTo || null;
  if (regNewest && (!winTo || regNewest > winTo)) winTo = regNewest;   // the register can run past the VT case date

  var last = null, streak = null, best = null;
  if (worked && worked.length && tgt != null) {
    var l = worked[worked.length - 1]; last = { d: l.d, sales: l.s, hit: l.s >= tgt };
    streak = 0; for (var i = worked.length - 1; i >= 0 && worked[i].s >= tgt; i--) streak++;
  }
  (row.days || []).forEach(function (r) { if (r && (r.sales || 0) > 0 && (!best || r.sales > best.sales)) best = { d: r.d, sales: r.sales }; });
  if (SC) return schedToday(tiles, winFrom, winTo, SC, SS, pace0, daysDone, daysTotal, daysLeft, F, reg);
  return {
    tiles: tiles,
    /* the days the tiles cover — the business month so far; null when there is none, so no page prints a window whose
       end precedes its start (the owner's screenshot read "26 Nov – 10 Nov") */
    window: winFrom && winTo && winFrom <= winTo ? { from: winFrom, to: winTo } : null,
    number: { target: monthTarget, perDayTarget: tgt, sales: sales, daysDone: daysDone, daysTotal: daysTotal, daysLeft: daysLeft,
      need: need, perDay: perDay, reached: need === 0 },
    /* the tracking strip's verdict uses the SAME floor as the tiles, so its words ("over target", "nearly there",
       "room to push") can never sit beside a contradicting tile, and the page carries no band of its own */
    track: { sales: sales, target: tgt != null ? round(tgt * daysDone, 1) : null, pct: m.toTarget != null ? m.toTarget : null,
      /* a target with no working day counted is NOT STARTED, never "no target" — the owner's screenshot had "target of 150"
         and "we need a target on file" on one page */
      status: tgt == null ? 'none' : !(daysDone > 0) || ctx.stale ? 'notStarted' : m.toTarget == null ? 'none' : m.toTarget >= 1 ? 'pass' : m.toTarget >= F ? 'watch' : 'focus' },
    last: last, streak: streak, best: best, register: !!reg
  };
}

/* the scheduler's number for today and tracking strip (spec 080), in SCHEDULED CASES against the Scheduling sheet:
   the number is the next bracket above what they have scheduled; the strip is the first bracket's daily pace × the
   days worked. unit:'scheduled' tells the page which words to use; waiting:true = no Schedulers Data for the month. */
function schedToday(tiles, winFrom, winTo, SC, SS, pace0, daysDone, daysTotal, daysLeft, F, reg) {
  var B = (SS && SS.brackets) || [], got = SC.loaded ? SC.scheduled : null;
  var next = got == null ? B[0] || null : B.filter(function (b) { return b.scheduled > got; })[0] || null;
  var need = got != null && next ? next.scheduled - got : null;
  var paceT = pace0 != null && daysDone > 0 ? pace0 * daysDone : null, pct = got != null && paceT ? got / paceT : null;
  return {
    tiles: tiles,
    window: winFrom && winTo && winFrom <= winTo ? { from: winFrom, to: winTo } : null,
    number: { unit: 'scheduled', waiting: !SC.loaded, target: next ? next.scheduled : (B.length ? B[B.length - 1].scheduled : null),
      bracketComm: next ? next.comm : null, perDayTarget: pace0, sales: got, daysDone: daysDone, daysTotal: daysTotal, daysLeft: daysLeft,
      need: need, perDay: need != null && need > 0 && daysLeft > 0 ? Math.ceil(need / daysLeft) : null, reached: got != null && !next, top: got != null && !next },
    track: { unit: 'scheduled', waiting: !SC.loaded, sales: got, target: paceT, pct: pct,
      status: !SC.loaded ? 'waiting' : !(daysDone > 0) ? 'notStarted' : pct == null ? 'none' : pct >= 1 ? 'pass' : pct >= F ? 'watch' : 'focus' },
    last: null, streak: null, best: null, register: !!reg
  };
}

/* ---------------------------------------------------------------- digest (plan §P) ---- */
function driversOnce(cycleKey) { return driversFor(cycleKey).map(function (d) { return { k: d.k, label: d.label, w: d.w, dir: d.dir, note: d.note }; }); }
/* THE PUBLISHED SHAPE (size: a full business month of ~48 agents is ~530 KB as objects, ~85 % of it day rows). So every
   days[] in the digest is COLUMNAR — one array per day in the order of the top-level dayCols — and every fraction is kept
   to six decimals (a rate is printed to 0.1 %). The agent row drops the weekly / daily lead-source splits (PULSE's pages
   only) and the per-agent driver labels and notes, which travel once in drivers. Nothing is recomputed: values are carried. */
var DAY_COLS = ['d', 'sales', 'fitted', 'scheduled', 'missed', 'cancelled', 'fitDone', 'missAppt', 'due', 'value', 'fitRate', 'missRate', 'schedRate', 'canRate'];
function six(v) { return typeof v === 'number' && v % 1 !== 0 ? Math.round(v * 1e6) / 1e6 : v; }
function dayCells(x) { return DAY_COLS.map(function (k) { return x[k] == null ? null : six(x[k]); }); }
function compact(o) {
  if (Array.isArray(o)) return o.map(compact);
  if (!o || typeof o !== 'object') return six(o);
  var r = {}; for (var k in o) r[k] = k === 'days' && Array.isArray(o[k]) ? o[k].map(dayCells) : compact(o[k]);
  return r;
}
/* spec 080: a scheduler's own month — the cases the Schedulers Data file names them on, sold inside the business month
   to date (soldOn, which that same file sets from its col B). NOT apptOn: the merge reads col M "Date Scheduled" but
   stores no column for it, and the book's apptOn is the Scheduled & Missed APPOINTMENT day — a December booking for a
   January fitting would land in January. loaded = the month has ANY scheduler-attributed sale, i.e. a Schedulers Data
   file covers it; without one the page waits, never a R0. */
function schedCount(list) {
  var n = list.length, fitted = list.filter(function (f) { return f.installed; }).length, cancelled = list.filter(function (f) { return f.st === 'cancelled'; }).length;
  return { scheduled: n, fitted: fitted, cancelled: cancelled, fitRate: n ? fitted / n : null, canRate: n ? cancelled / n : null };
}
/* byWeek / byDay — the scheduler's My Progress tables (never "weeks"/"days": the digest compactor rewrites a key called
   days into the seller's day columns) */
function schedStats(code, facts, from, to, weeks, dates) {
  var on = function (f) { return !!f.soldOn && f.soldOn >= from && f.soldOn <= to; };
  var loaded = facts.some(function (f) { return f.sch && on(f); }), mine = facts.filter(function (f) { return f.sch === code && on(f); });
  var r = schedCount(mine); r.loaded = loaded;
  /* no file for the month → nothing to tabulate (the page says so once); and only days with a booking travel, so a
     scheduler row costs the digest a few hundred bytes, not a month of empty days (verify-vt-digest D7 size bound) */
  r.byWeek = !loaded ? [] : (weeks || []).filter(function (w) { return w.from <= to; }).map(function (w) {
    var x = schedCount(mine.filter(function (f) { return f.soldOn >= w.from && f.soldOn <= w.to; })); x.from = w.from; x.to = w.to; return x; });
  r.byDay = !loaded ? [] : (dates || []).map(function (d) { var x = schedCount(mine.filter(function (f) { return f.soldOn === d; })); x.d = d; return x; })
    .filter(function (x) { return x.scheduled > 0; });
  return r;
}
function digestRow(a) {
  var r = {}; for (var k in a) if (k !== 'leadWeeks' && k !== 'leadDays') r[k] = a[k];
  r.rating = copy(a.rating); r.rating.parts = (a.rating.parts || []).map(function (p) { var q = copy(p); delete q.label; delete q.note; return q; });
  /* which commission sheet this agent is priced on. Agent Analytics loads vt-view.js and NOT this engine, so the
     plan is decided here and travels — the page may never derive it (and null means "no sheet", not "no earnings"). */
  r.commPlan = vtCommPlan(a.sub, a.tenure);
  return r;
}
/* WHERE A VT AGENT STANDS (spec 080, rule book `position`): rank by fitments done in the business month to date among
   SELLERS only — an agent on a commission sheet; the Scheduling sub-campaign books installs and is neither ranked nor
   counted — in the agent's team (tlCode) and on the VT floor. Equal figures share a position and the next one skips
   (competition ranking: 1, 1, 3). A seller with 0 fitments is ranked: with data loaded a zero is an outcome. An empty
   month ranks nobody. Shown, never scored. The page paints these; it never ranks. */
function positionsFor(agents, empty) {
  var P = R.position, fit = function (a) { var v = a.mtd && a.mtd[P.basis]; return typeof v === 'number' ? v : 0; };
  /* a scheduler has a sheet of their own since spec 080 round 2 (VT_SCHED, paid on cases scheduled) but books installs,
     never sells — so a sheet alone no longer makes a seller; the Scheduling sub is named out */
  var isSched = function (a) { return String(a.sub || '').toLowerCase() === 'scheduling'; };
  var sellers = agents.filter(function (a) { return !isSched(a) && (!P.sellersOnly || vtCommPlan(a.sub, a.tenure) != null); });
  var rankIn = function (list, a) { var f = fit(a); return 1 + list.filter(function (x) { return fit(x) > f; }).length; };
  var out = {};
  agents.forEach(function (a) {
    if (empty) { out[a.code] = { position: null, why: 'empty' }; return; }
    if (sellers.indexOf(a) < 0) { out[a.code] = { position: null, why: String(a.sub || '').toLowerCase() === 'scheduling' ? 'scheduling' : 'nosheet' }; return; }
    var team = sellers.filter(function (x) { return (x.tlCode || '') === (a.tlCode || ''); });
    out[a.code] = { position: { team: { pos: rankIn(team, a), n: team.length }, floor: { pos: rankIn(sellers, a), n: sellers.length }, basis: P.basis, trend: trendFor(a) }, why: null };
  });
  return out;
}
/* this week against last, as VAS trendOf (7% band, rule `position.trendBand`): the newest week with a working day so far (a
   week still ahead has wd 0) against the one before it, fitments done per working day (raw counts when a week carries no `wd`).
   null — no trend shown — until both weeks exist (spec 080 research R5). */
function trendFor(a) {
  var band = R.position.trendBand, ws = (a.weeks || []).filter(function (w) { return typeof w[R.position.basis] === 'number' && w.wd !== 0; });
  if (ws.length < 2) return null;                                   // one week so far: nothing to compare, so no trend is shown
  var rate = function (w) { var v = w[R.position.basis]; return typeof w.wd === 'number' ? (w.wd > 0 ? v / w.wd : null) : v; };
  var r = rate(ws[ws.length - 1]), p = rate(ws[ws.length - 2]);
  if (r == null || p == null) return null;
  if (p === 0) return { dir: r > 0 ? 'up' : 'flat', pct: null };    // from nothing last week: any fitment is a climb
  var pc = (r - p) / p;
  return { dir: pc > band ? 'up' : (pc < -band ? 'down' : 'flat'), pct: Math.round(pc * 1000) / 1000 };
}
/* the mean fitments done of the sellers on each commission sheet — "Where you stand" compares like for like (spec 080 Q8) */
function sheetAverages(agents) {
  var acc = {};
  agents.forEach(function (a) {
    /* fitments averaged per selling sheet; the Scheduling sheet (VT_SCHED) is paid on cases scheduled, so it has no average here */
    var plan = vtCommPlan(a.sub, a.tenure); if (!plan || String(a.sub || '').toLowerCase() === 'scheduling') return;
    var v = a.mtd && typeof a.mtd.fitDone === 'number' ? a.mtd.fitDone : 0;
    (acc[plan] = acc[plan] || { n: 0, sum: 0 }); acc[plan].n++; acc[plan].sum += v;
  });
  var out = {}; Object.keys(acc).forEach(function (k) { out[k] = { n: acc[k].n, fitDone: Math.round(acc[k].sum / acc[k].n * 10) / 10 }; });
  return out;
}
/* digest(model, {updatedAt}) — `empty` is DERIVED (no in-play sale anywhere on the floor), never the caller's say-so */
function digest(M, opts) {
  opts = opts || {};
  var fl = M.floor && M.floor.mtd, empty = !(fl && fl.sales > 0) && !M.agents.some(function (a) { return a.mtd && a.mtd.sales > 0; });
  var POS = positionsFor(M.agents, empty);
  return { scorecard: 'vt', version: R.version, rulesVersion: R.version, period: M.period, empty: empty, updatedAt: opts.updatedAt || null,
    workingDays: M.workingDays, workingDaysElapsed: M.workingDaysElapsed, trackFrom: M.trackFrom, weeks: M.weeks, dates: M.dates, drivers: driversOnce(M.period && M.period.key),
    agents: compact(M.agents.map(function (a) { var r = digestRow(a), p = POS[a.code] || { position: null, why: null }; r.position = p.position; r.positionWhy = p.why; return r; })),
    sheetAvg: empty ? {} : sheetAverages(M.agents), notRated: M.notRated, tlAgg: compact(M.tlAgg), subAgg: compact(M.subAgg), leadAgg: compact(M.leadAgg),
    floor: compact(M.floor), budgets: M.budgets, gaps: M.gaps || null, dayCols: DAY_COLS, minima: { cases: R.rating.minCases, trackedDays: R.rating.minTrackedDays, floor: R.rating.floor },
    vtComm: vtCommFor(M.period && M.period.key) };
}
function emptyCyclePayload(cycleKey, opts) {
  var c = cycleByKey(cycleKey), bud = budgetFor(cycleKey);
  return { scorecard: 'vt', version: R.version, rulesVersion: R.version, period: { key: c.key, from: c.from, to: c.to, asOf: null, hrsAsAt: null, stale: true, newestOn: null }, empty: true,
    updatedAt: (opts && opts.updatedAt) || null, workingDays: workingDaysBetween(c.from, c.to), workingDaysElapsed: null, weeks: weeksOf(c), dates: [],
    drivers: driversOnce(cycleKey), agents: [], notRated: [], tlAgg: [], subAgg: {}, leadAgg: {},
    floor: { mtd: null, weeks: [], days: [], hrsAhead: null, unmatched: null }, trackFrom: null, gaps: null, dayCols: DAY_COLS, minima: { cases: R.rating.minCases, trackedDays: R.rating.minTrackedDays, floor: R.rating.floor },
    budgets: bud ? { cycle: bud.cycle, fitment: bud.b.fitment, missed: bud.b.missed, cancelled: bud.b.cancelled, hrsShare: bud.b.hrsShare, spd: bud.b.spd } : null,
    vtComm: vtCommFor(cycleKey) };   // the model is published even on an empty cycle: the calculator works from day one
}

/* ---------------------------------------------------------------- the dashboard (072) ----
 * VTEngine.dashboard(book, roster, {cycleKey, view, asOf, prev, isDataOnlyDay, filters}) — the whole
 * VT Report page as one object. PURE: no DOM, no fetch, no clock (asOf comes in), the book is never
 * mutated, and the same inputs always give the same answer. THE ENGINE DECIDES, THE PAGE PAINTS: the
 * page holds no arithmetic and no threshold, and every target here is a rule-book value that carries
 * its Sales Review cell so the panel can name it on screen.
 *
 * It sits BESIDE model() rather than inside it: four views over twenty panels would bloat the one
 * function three live pages and the digest depend on (plan, Complexity Tracking).
 *
 * The four views (rule book views.list) and the asymmetry that makes them balance: Sales and Fitments
 * add the pre-cycle Fitted term, while Scheduled / Missed / Cancelled are IN-CYCLE ONLY. That is what
 * the owner's own Sales Review cells do (spec F0-9) and it is why K17 reconciles; "fixing" it would
 * break the reconciliation. Lead time and upcoming fitments cover ALL bookings whatever the view.
 */
function cycleBudgetFor(cycleKey) {
  var r = resolveSection('cycleBudget', cycleKey);
  if (!r) return null;
  var who = r.entered ? ' (entered in the app' + (LIVE[r.cycle].by ? ' by ' + LIVE[r.cycle].by : '') + ')' : '';
  if (r.cycle === cycleKey) return { cycle: cycleKey, b: r.b, fallback: false, entered: r.entered, words: 'Targets are the Sales Review\'s own, for ' + cycleKey + who + '.' };
  return { cycle: r.cycle, b: r.b, fallback: true, entered: r.entered, words: 'No targets are on file for ' + cycleKey + ', so the ' + r.cycle + ' targets are shown and named' + who + '.' };
}
/* the campaign → channel map, exact match on the raw Campaign/Partner, unmapped → Other (FR-026).
   With no Schedulers Data row the campaign is unknown, so the engine's own lead-source GROUP stands
   in — the daily exports keep every channel panel working (spec edge case). */
var _CMAP = null;
function campaignChannelMap() {
  if (_CMAP) return _CMAP;
  _CMAP = {}; var M = R.channels.campaignMap;
  Object.keys(M).forEach(function (k) { _CMAP[norm(k)] = M[k]; });
  return _CMAP;
}
function channelOf(campaign, leadSource) {
  var c = strCell(campaign), m = campaignChannelMap();
  if (c) return m[norm(c)] || R.channels.unmapped;
  var g = leadGroupOf(leadSource);
  return g && R.channels.keys.indexOf(g) > -1 ? g : R.channels.unmapped;
}
function viewDef(key) {
  var L = R.views.list, k = key || R.views.default;
  for (var i = 0; i < L.length; i++) if (L[i].k === k) return L[i];
  return L[0];
}
function ratio(a, b) { return b > 0 ? a / b : null; }
function fmtN(n) { return n == null ? R.reports.absent : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function fmtP(x) { return x == null ? R.reports.absent : (x * 100).toFixed(1) + '%'; }
function fmtR(n) { return n == null ? R.reports.absent : fmtN(n); }
function fill(tpl, vals) { return String(tpl).replace(/\{(\w+)\}/g, function (m, k) { return vals[k] == null ? R.reports.absent : String(vals[k]); }); }

/* one pass over the book → the dashboard's facts. Customer data is never in the book and is never
   read here; a scheduler, an agent or a referrer travels as the name the source typed (PII stays out
   of every output but the staff name the report already carries). */
/* SPEC 081 — THE REPORT COLUMNS A DAILY FILE CAN GIVE (owner 2026-12-08: "when we upload the bi and schedulers, we build
   the december then the next month and so on"). The ONE place Campaign and GWP are decided for a case row:
     Campaign: a master upload (campaignRpt) → "Referral Agent" when the row has a referring agent → the label of the
               partner's lead source (Panimax split by the seller's sub-campaign, D2) → the partner as typed → null.
     GWP:      a master upload (gwpRpt) → for a FITTED case, the November price of its BI Product Bundle → null (an
               unpriced bundle is named, never 0). The S&M bundle names are too coarse, so an open case is never priced.
   Every value says where it came from (campaignBasis / gwpBasis), so a page can label a derived figure as derived. */
function reportDerived(row, statusNow) {
  var Dv = R.derived, out = { campaign: null, campaignBasis: null, gwp: null, gwpBasis: null, unpricedBundle: null };
  var typed = strCell(row.campaignRpt);
  if (typed) { out.campaign = typed; out.campaignBasis = 'master'; }
  else if (strCell(row.referringName)) { out.campaign = Dv.referralCampaign; out.campaignBasis = 'referrer'; }
  else if (Dv.campaignFromLeadSource[row.leadSource]) { out.campaign = Dv.campaignFromLeadSource[row.leadSource]; out.campaignBasis = 'partner'; }
  else if (strCell(row.partnerRaw)) { out.campaign = strCell(row.partnerRaw); out.campaignBasis = 'partner'; }
  if (row.gwpRpt != null) { out.gwp = +row.gwpRpt; out.gwpBasis = 'master'; }
  else if (Dv.gwpFromBundleStatuses.indexOf(statusNow === undefined ? row.status : statusNow) > -1) {
    var b = strCell(row.bundle), p = b != null && Object.prototype.hasOwnProperty.call(Dv.bundleGwp, b) ? Dv.bundleGwp[b] : null;
    if (p != null) { out.gwp = p; out.gwpBasis = 'bundle'; } else out.unpricedBundle = b || '(no bundle)';
  }
  return out;
}
/* the GWP sentence: where each figure came from, and how many fitted cases could not be priced (named, never 0) */
function gwpWords(F) {
  var b = F.basis.gwp, un = F.unpricedBundles.reduce(function (s, x) { return s + x.cases; }, 0);
  if (!F.gwpLoaded) return 'No GWP yet: no fitted case in the book is on a priced bundle and no Schedulers Data upload carries one; nothing is painted here and no figure is guessed.';
  var parts = [];
  if (b.bundle) parts.push(fmtN(b.bundle) + ' fitted case' + (b.bundle === 1 ? ' is' : 's are') + ' priced from the bundle list (the November master\'s most common price per BI Product Bundle: a projection, not the booked figure)');
  if (b.master) parts.push(fmtN(b.master) + ' case' + (b.master === 1 ? '' : 's') + ' carry the GWP typed on a Schedulers Data upload, which wins');
  var s = 'GWP: ' + parts.join('; ') + '.';
  if (un) s += ' ' + fmtN(un) + ' fitted case' + (un === 1 ? ' is' : 's are') + ' on a bundle not on the list and show no GWP: ' + F.unpricedBundles.map(function (x) { return x.bundle; }).join(', ') + '.';
  return s + ' Open cases are never priced from a bundle. It is not the engine\'s fitted value, which is the BI charge: see ' + R.reports.gwp.notSource;
}
function dashFacts(book, cyc, asOf) {
  var evBy = {}; (book.events || []).forEach(function (e) { (evBy[e.caseNumber] = evBy[e.caseNumber] || []).push(e); });
  for (var k0 in evBy) evBy[k0].sort(function (a, b) { return a.onDate < b.onDate ? -1 : a.onDate > b.onDate ? 1 : a.to === b.from ? -1 : b.to === a.from ? 1 : 0; });
  var out = [], noSaleDay = 0, anyGwp = false, anyScheduler = false, unpriced = {}, basis = { gwp: { master: 0, bundle: 0 }, campaign: { master: 0, referrer: 0, partner: 0 } };
  sortedKeys(book.cases).forEach(function (cn) {
    var row = book.cases[cn], st = statusAt(row, evBy[cn], asOf);
    if (!st) return;
    var dv = reportDerived(row, st);                          /* spec 081: master value, else derived from the dailies */
    if (dv.gwp != null) anyGwp = true;
    if (strCell(row.schedulerName)) anyScheduler = true;
    if (!row.soldOn) { noSaleDay++; return; }                 /* in play, never counted as a sale on any day */
    if (row.soldOn > asOf) return;
    var campaign = dv.campaign;
    if (dv.gwpBasis) basis.gwp[dv.gwpBasis]++;
    if (dv.campaignBasis) basis.campaign[dv.campaignBasis]++;
    if (dv.unpricedBundle) unpriced[dv.unpricedBundle] = (unpriced[dv.unpricedBundle] || 0) + 1;
    out.push({
      cn: cn, st: st, soldOn: row.soldOn, apptOn: row.apptOn || null,
      current: row.soldOn >= cyc.from && row.soldOn <= cyc.to, pre: row.soldOn < cyc.from,
      campaign: campaign, channel: channelOf(campaign, row.leadSource),
      gwp: dv.gwp, gwpBasis: dv.gwpBasis, campaignBasis: dv.campaignBasis,
      scheduler: strCell(row.schedulerName), schedulerCb: row.schedulerCb || null,
      agent: strCell(row.sellerName), agentCb: row.sellerCb || null,
      referrer: strCell(row.referringName), referrerCb: row.referringCb || null,
      resultRpt: row.resultRpt || null
    });
  });
  return { facts: out, noSaleDay: noSaleDay, gwpLoaded: anyGwp, schedulersLoaded: anyScheduler, basis: basis,
    unpricedBundles: sortedKeys(unpriced).map(function (b) { return { bundle: b, cases: unpriced[b] }; }) };
}
/* the five lead-time buckets over one scheduled set, frozen at `asAt`, split on the cycle end (D5/D6).
   `past` is carried separately: the workbook's K18 adds the FIVE, and so do we. */
function bucketRows(scheduled, asAt, cycleTo, budgetBase) {
  var B = R.periods.leadTimeBuckets, share = R.dashboardHrsShare, tally = {}, past = 0, unreach = {};
  B.forEach(function (b) { tally[b.k] = 0; });
  scheduled.forEach(function (f) { var k = hrsBucket(f.apptOn, asAt, cycleTo); if (k) tally[k]++; });
  past = tally.past;
  var ahead = B.filter(function (b) { return b.k !== 'past'; }), total = ahead.reduce(function (s, b) { return s + tally[b.k]; }, 0);
  /* a bucket whose rule cannot be satisfied between the as-at and the cycle end is structurally empty,
     not missing data: '72+ in cycle' needs minDays of room before the cycle end (F0-15, Q4). */
  ahead.forEach(function (b) { unreach[b.k] = b.cutoff === 'cycle.to' && b.cutoffOp === '<=' && b.minDays != null && cycleTo != null && dayDiff(cycleTo, asAt) < b.minDays; });
  return {
    rows: ahead.map(function (b) {
      var target = share[b.k] == null || budgetBase == null ? null : share[b.k] * budgetBase;
      return { k: b.k, label: b.label, count: tally[b.k], share: ratio(tally[b.k], total), target: target,
        attainment: target > 0 ? tally[b.k] / target : null, structuralZero: !!(unreach[b.k] && tally[b.k] === 0),
        words: unreach[b.k] && tally[b.k] === 0 ? R.dashboardHrsShare.structuralZero : null };
    }),
    total: total, past: past
  };
}
function dashboard(book, roster, opts) {
  opts = opts || {}; book = book || emptyBook();
  var V = R.views, CH = R.channels, vd = viewDef(opts.view);
  var cyc = opts.cycleKey ? cycleByKey(opts.cycleKey) : cycleOf(opts.asOf);
  var seen = null; for (var c0 in book.cases) seen = maxD(seen, book.cases[c0].lastSeen, book.cases[c0].statusOn, book.cases[c0].soldOn);
  var asOf = opts.asOf || seen, DO = opts.isDataOnlyDay;
  var F = dashFacts(book, cyc, asOf), facts = F.facts;
  var maxSold = null, minSold = null;
  facts.forEach(function (f) { maxSold = maxD(maxSold, f.soldOn); minSold = minD(minSold, f.soldOn); });
  var dataThrough = minD(cyc.to, maxSold), hAsAt = dataThrough ? hrsAsAt(dataThrough) : null;

  /* ---- the view: one predicate for the SALES set, one for the open outcomes (F0-9) ---- */
  var only = vd.preCycle && vd.preCycle.include ? vd.preCycle.onlyStatus : undefined;
  var inSales = vd.k === 'rollovers' ? function (f) { return f.pre; }
    : !vd.preCycle.include ? function (f) { return f.current; }
      : only ? function (f) { return f.current || (f.pre && f.st === only); }
        : function () { return true; };
  var inOpen = vd.openOutcomesInCycleOnly ? function (f) { return f.current; } : inSales;
  var sales = facts.filter(inSales), open = facts.filter(inOpen);
  var countOf = function (list, st) { var n = 0; for (var i = 0; i < list.length; i++) if (list[i].st === st) n++; return n; };
  var sumGwp = function (list, test) { var s = 0, any = false; list.forEach(function (f) { if (test(f) && f.gwp != null) { s += f.gwp; any = true; } }); return any || F.gwpLoaded ? s : null; };
  function tallySet(sl, op) {
    var t = { sales: sl.length, fitted: countOf(sl, 'fitted'), scheduled: countOf(op, 'scheduled'), missed: countOf(op, 'missed'), cancelled: countOf(op, 'cancelled') };
    t.gwpFitted = F.gwpLoaded ? sumGwp(sl, function (f) { return f.st === 'fitted'; }) : null;
    t.gwpTotal = F.gwpLoaded ? sumGwp(sl, function () { return true; }) : null;
    t.fitRate = ratio(t.fitted, t.sales); t.missRate = ratio(t.missed, t.sales);
    t.schedRate = ratio(t.scheduled, t.sales); t.canRate = ratio(t.cancelled, t.sales);
    return t;
  }
  var counts = tallySet(sales, open);
  var rates = { fitRate: counts.fitRate, missRate: counts.missRate, schedRate: counts.schedRate, canRate: counts.canRate };

  /* ---- dialing days and the straight-line forecast (FR-036..FR-040) ---- */
  var wdOf = function (a, b) { return a && b && a <= b ? workingDaysBetween(a, b, DO) : 0; };
  var ddTotal = wdOf(cyc.from, cyc.to), ddElapsed = wdOf(cyc.from, dataThrough);
  var dialing = { total: ddTotal, elapsed: ddElapsed, left: ddTotal - ddElapsed, pct: ratio(ddElapsed, ddTotal),
    words: 'Dialing day ' + ddElapsed + ' of ' + ddTotal + ', the working days of the cycle on the rule book\'s calendar.' };
  var bud = cycleBudgetFor(cyc.key), cb = bud ? bud.b : null;
  var pace = function (actual) { return ddElapsed > 0 ? actual / ddElapsed * ddTotal : null; };
  var forecast = { sales: pace(counts.sales), fitments: pace(counts.fitted), method: R.forecast.method,
    label: R.forecast.label, basis: R.forecast.formula, elapsed: ddElapsed, total: ddTotal,
    words: 'A ' + R.forecast.label + ': ' + R.forecast.formula + ', over the cycle\'s dialing days.' };
  var budget = bud ? {
    cycle: bud.cycle, fallback: bud.fallback, words: bud.words, cells: cb.cells,
    sales: cb.sales, fitments: cb.fitments, fitmentRate: cb.fitmentRate['*'],
    cancelledPct: cb.cancelledPct['*'], missedPct: cb.missedPct['*'], scheduledPct: cb.scheduledPct['*'],
    headcount: cb.headcount, dialingDays: cb.dialingDays,
    achievement: ratio(counts.sales, cb.sales.total), fitAchievement: ratio(counts.fitted, cb.fitments.total),
    forecastVsSales: ratio(forecast.sales, cb.sales.total), forecastVsFitments: ratio(forecast.fitments, cb.fitments.total)
  } : null;
  if (budget) { forecast.salesVsBudget = budget.forecastVsSales; forecast.fitmentsVsBudget = budget.forecastVsFitments; }

  /* ---- the five lead-time buckets: the view's scheduled set, and every booking there is (FR-029) ---- */
  var base = cb ? cb.scheduledPct['*'] * cb.sales[CH.keys[0]] : null;   /* SR B94 = 0.75 x B88, B88 = 0.1 x B52 */
  var bkView = bucketRows(open.filter(function (f) { return f.st === 'scheduled'; }), hAsAt, cyc.to, base);
  var bkAll = bucketRows(facts.filter(function (f) { return f.st === 'scheduled'; }), hAsAt, cyc.to, base);
  var bucketWords = 'Lead time is frozen at ' + hAsAt + ' (the extract plus one day), never a clock, and the two 72+ buckets split on the cycle end ' + cyc.to + '.';

  /* ---- channels (the donut shape) and campaigns (the ranked-bar shape) ---- */
  var byChannel = CH.keys.map(function (k) {
    var sl = sales.filter(function (f) { return f.channel === k; }), op = open.filter(function (f) { return f.channel === k; });
    var t = tallySet(sl, op);
    t.k = k; t.label = CH.labels[k]; t.srLabel = CH.salesReviewLabels[k];
    t.share = ratio(t.sales, counts.sales);
    t.salesBudget = cb && cb.sales[k] != null ? cb.sales[k] : null;
    t.fitmentBudget = cb && cb.fitments[k] != null ? cb.fitments[k] : null;
    t.fitmentRateBudget = cb ? cb.fitmentRate['*'] : null;
    t.achievement = ratio(t.sales, t.salesBudget);
    t.forecastSales = pace(t.sales); t.forecastFitments = pace(t.fitted);
    t.targetWords = t.salesBudget == null ? 'This channel has an actual and no target: the Sales Review carries no budget row for it.' : bud.words;
    return t;
  });
  var campNames = {}; sales.forEach(function (f) { if (f.campaign) campNames[f.campaign] = 1; });
  var campaigns = sortedKeys(campNames).map(function (name) {
    var sl = sales.filter(function (f) { return f.campaign === name; }), op = open.filter(function (f) { return f.campaign === name; });
    var t = tallySet(sl, op); t.name = name; t.channel = channelOf(name, null);
    t.share = ratio(t.sales, counts.sales); t.rollup = false;
    t.mapped = !!campaignChannelMap()[norm(name)];
    return t;
  }).sort(function (a, b) { return b.sales - a.sales || (a.name < b.name ? -1 : 1); });
  var unmapped = campaigns.filter(function (c) { return !c.mapped; }).map(function (c) { return c.name; });
  var rollups = sortedKeys(CH.rollups).map(function (rk) {
    var r = CH.rollups[rk], mem = r.members;
    var sl = sales.filter(function (f) { return mem.indexOf(f.channel) > -1; }), op = open.filter(function (f) { return mem.indexOf(f.channel) > -1; });
    var t = tallySet(sl, op); t.k = rk; t.label = r.label; t.members = mem.slice(); t.rollup = true;
    t.salesBudget = cb ? mem.reduce(function (s, m) { return s + (cb.sales[m] || 0); }, 0) : null;
    t.fitmentBudget = cb ? mem.reduce(function (s, m) { return s + (cb.fitments[m] || 0); }, 0) : null;
    t.words = r.label + ' is a named roll-up of ' + mem.map(function (m) { return CH.labels[m]; }).join(' + ') + ' and is never counted twice in a total.';
    return t;
  });

  /* ---- Performance Trend: the workbook's own week window, the engine's own cycle weeks (FR-021..024) ---- */
  var minSoldV = null, maxSoldV = null;
  sales.forEach(function (f) { minSoldV = minD(minSoldV, f.soldOn); maxSoldV = maxD(maxSoldV, f.soldOn); });
  var weeks = [];
  if (minSoldV) {
    for (var w = mondayOf(minSoldV); w < cyc.from; w = addDays(w, 7)) weeks.push({ from: w, to: minD(addDays(w, 6), addDays(cyc.from, -1)), preCycle: true, postCycle: false });
    weeksOf(cyc).forEach(function (x) { weeks.push({ from: x.from, to: x.to, preCycle: false, postCycle: false }); });
    if (maxSoldV > cyc.to) { var p = addDays(cyc.to, 1);
      while (p <= maxSoldV) { var pe = minD(addDays(mondayOf(p), 6), maxSoldV); weeks.push({ from: p, to: pe, preCycle: false, postCycle: true }); p = addDays(pe, 1); } }
  }
  weeks = weeks.map(function (x) {
    var sl = sales.filter(function (f) { return f.soldOn >= x.from && f.soldOn <= x.to; });
    var op = open.filter(function (f) { return f.soldOn >= x.from && f.soldOn <= x.to; });
    var t = tallySet(sl, op), dd = x.preCycle || x.postCycle ? null : wdOf(maxD(x.from, cyc.from), minD(x.to, cyc.to));
    t.k = x.from; t.from = x.from; t.to = x.to; t.label = short(x.from) + ' – ' + short(x.to);
    t.preCycle = x.preCycle; t.postCycle = x.postCycle; t.dialingDays = dd;
    t.fittedOnly = !!(x.preCycle && vd.preCycle && vd.preCycle.onlyStatus === 'fitted');
    t.target = dd != null && cb && ddTotal > 0 ? cb.sales.total / ddTotal * dd : null;
    t.words = t.fittedOnly ? V.rollover.preCycleWeeksAreFittedOnly : null;
    return t;
  });
  var weekWords = 'Weeks are the engine\'s cycle weeks, ' + R.periods.weekWindow + '. Each week\'s target is the cycle sales budget over the cycle\'s dialing days, times that week\'s dialing days.';

  /* ---- the previous cycle, the KPI cards and the Detailed Breakdown ---- */
  var pv = opts.prev && (opts.prev.counts || opts.prev), prevOk = !!(pv && pv.sales != null);
  var prevCycle = { present: prevOk, cycle: (opts.prev && opts.prev.cycle) || null,
    words: prevOk ? 'Change is against ' + ((opts.prev && opts.prev.cycle) || 'the previous cycle') + '.'
      : 'There is no previous cycle on file, so every change reads ' + R.reports.absent + ' — never 0 and never a percentage of nothing.' };
  var deltaOf = function (now, was) { return prevOk && was != null && now != null ? { abs: now - was, pct: ratio(now - was, was) } : null; };
  var kpis = [
    { k: 'sales', label: 'Total Sales', value: counts.sales, delta: deltaOf(counts.sales, prevOk ? pv.sales : null),
      words: fmtN(counts.sales) + ' sales in view.', cell: 'Sales Review C51 / Exco Summary B7' },
    { k: 'fitted', label: 'Total Fitments', value: counts.fitted, delta: deltaOf(counts.fitted, prevOk ? pv.fitted : null),
      pct: rates.fitRate, budget: budget ? budget.fitmentRate : null, scored: false,
      words: fmtN(counts.fitted) + ' fitted, ' + fmtP(rates.fitRate) + ' of sales, against the dashboard\'s flat ' + fmtP(budget ? budget.fitmentRate : null) + ' target.',
      cell: 'Sales Review C57 / B63' },
    { k: 'cancelled', label: 'Cancellations', value: counts.cancelled, delta: deltaOf(counts.cancelled, prevOk ? pv.cancelled : null),
      pct: rates.canRate, budget: budget ? budget.cancelledPct : null, scored: false,
      words: fmtN(counts.cancelled) + ' cancelled, ' + fmtP(rates.canRate) + ' of sales, beside the ' + fmtP(budget ? budget.cancelledPct : null) + ' budget. Shown, never scored.',
      cell: 'Sales Review C75 / C81' },
    { k: 'missed', label: 'Missed', value: counts.missed, delta: deltaOf(counts.missed, prevOk ? pv.missed : null),
      pct: rates.missRate, budget: budget ? budget.missedPct : null, scored: false,
      words: fmtN(counts.missed) + ' missed, ' + fmtP(rates.missRate) + ' of sales, beside the ' + fmtP(budget ? budget.missedPct : null) + ' budget. Shown, never scored.',
      cell: 'Sales Review C69' },
    { k: 'targetAchieved', label: 'Target Achieved', value: budget ? budget.achievement : null,
      delta: deltaOf(budget ? budget.achievement : null, prevOk ? pv.achievement : null),
      words: budget ? fmtP(budget.achievement) + ' of the ' + fmtN(budget.sales.total) + ' cycle sales budget' : 'No cycle sales budget is on file.',
      cell: budget ? budget.cells.sales : null }
  ];
  var breakdown = byChannel.map(function (t) {
    return { k: t.k, label: t.label, srLabel: t.srLabel, sales: t.sales, fitted: t.fitted, cancelled: t.cancelled, missed: t.missed,
      scheduled: t.scheduled, fitRate: t.fitRate, canRate: t.canRate, missRate: t.missRate, salesBudget: t.salesBudget,
      fitmentBudget: t.fitmentBudget, achievement: t.achievement, forecastSales: t.forecastSales, forecastFitments: t.forecastFitments,
      delta: deltaOf(t.sales, prevOk && pv.channels ? (pv.channels[t.k] || {}).sales : null) };
  });
  var breakdownTotals = { k: 'total', label: 'Total', sales: counts.sales, fitted: counts.fitted, cancelled: counts.cancelled,
    missed: counts.missed, scheduled: counts.scheduled, fitRate: rates.fitRate, canRate: rates.canRate, missRate: rates.missRate,
    salesBudget: budget ? budget.sales.total : null, fitmentBudget: budget ? budget.fitments.total : null,
    achievement: budget ? budget.achievement : null, forecastSales: forecast.sales, forecastFitments: forecast.fitments,
    delta: deltaOf(counts.sales, prevOk ? pv.sales : null), words: R.reports.totals };

  /* ---- GWP: the Schedulers Data figure, named, and never the engine's BI value (A7, FR-016) ---- */
  var gwp = {
    loaded: F.gwpLoaded,
    fitted: F.gwpLoaded ? counts.gwpFitted : null,
    total: F.gwpLoaded ? counts.gwpTotal : null,
    lost: F.gwpLoaded ? sumGwp(sales, function (f) { return f.st === 'cancelled' || f.st === 'missed'; }) : null,
    open: F.gwpLoaded ? sumGwp(open, function (f) { return R.status.open.indexOf(f.st) > -1 || f.st === 'cancelled'; }) : null,
    source: R.reports.gwp.source, notSource: R.reports.gwp.notSource,
    basis: F.basis.gwp, unpricedBundles: F.unpricedBundles,
    words: gwpWords(F)
  };

  /* ---- the Rollover Follow-up panel: always the pre-cycle position, whatever the view (FR-049) ---- */
  var preAll = facts.filter(function (f) { return f.pre; });
  var rollRow = function (list) {
    var t = tallySet(list, list);
    t.open = t.scheduled + t.cancelled + t.missed;
    t.fittedPct = ratio(t.fitted, t.sales); t.openPct = ratio(t.open, t.sales);
    t.gwpOpen = F.gwpLoaded ? sumGwp(list, function (f) { return f.st === 'scheduled' || f.st === 'cancelled' || f.st === 'missed'; }) : null;
    return t;
  };
  var rollover = {
    rows: CH.keys.map(function (k) { var r = rollRow(preAll.filter(function (f) { return f.channel === k; })); r.k = k; r.label = CH.labels[k]; return r; }),
    totals: rollRow(preAll),
    words: 'Rollovers are sales dated before ' + cyc.from + '. A fitted rollover counts towards this cycle; ' +
      R.views.rollover.openToAction.join(', ') + ' are open to action and must be scheduled or rebooked. This panel is always the pre-cycle position, whatever the view.'
  };
  rollover.totals.k = 'total'; rollover.totals.label = 'Total';

  /* ---- Upcoming Scheduled Fitments: all bookings, regardless of view (FR-048) ---- */
  var U = R.reports.upcomingFitments, booked = facts.filter(function (f) { return f.st === 'scheduled' && f.apptOn; });
  var upFrom = booked.reduce(function (m, f) { return !m || f.apptOn < m ? f.apptOn : m; }, null);
  var upTotal = facts.filter(function (f) { return f.st === 'scheduled'; }).length, upDates = [], shown = 0;
  if (upFrom) for (var i = 0; i < U.horizonDays; i++) {
    var d = addDays(upFrom, i), n = booked.filter(function (f) { return f.apptOn === d; }).length;
    shown += n; upDates.push({ d: d, count: n, share: ratio(n, upTotal) || 0 });
  }
  var upcoming = { from: upFrom, dates: upDates, total: upTotal,
    tail: { label: U.tailLabel, count: upTotal - shown, share: ratio(upTotal - shown, upTotal) || 0 },
    words: 'Upcoming fitments cover all bookings, including rollovers, whatever the view is set to. Dates run from the earliest booking.' };

  /* ---- the scheduler dimension and the four pivots (FR-045, FR-046) ---- */
  var personRows = function (list, op, dim) {
    var key = dim === 'agent' ? 'agent' : dim === 'referrer' ? 'referrer' : 'scheduler';
    var cbKey = dim === 'agent' ? 'agentCb' : dim === 'referrer' ? 'referrerCb' : 'schedulerCb';
    var names = {}; list.forEach(function (f) { if (f[key]) names[f[key]] = 1; });
    return sortedKeys(names).map(function (nm) {
      var mine = list.filter(function (f) { return f[key] === nm; }), mineOp = op.filter(function (f) { return f[key] === nm; });
      var t = tallySet(mine, mineOp);
      t.name = nm; t.cb = (mine[0] || {})[cbKey] || null; t.matched = !!t.cb;
      t.gwpLost = F.gwpLoaded ? sumGwp(mine, function (f) { return f.st === 'cancelled' || f.st === 'missed'; }) : null;
      t.pct = { fitted: ratio(t.fitted, t.sales), scheduled: ratio(t.scheduled, t.sales), cancelled: ratio(t.cancelled, t.sales), missed: ratio(t.missed, t.sales) };
      return t;
    });
  };
  var schRows = personRows(sales, open, 'scheduler');
  var schedulers = {
    loaded: F.schedulersLoaded, rows: schRows, headcount: schRows.length,
    headcountBudget: cb ? cb.headcount : null, headcountCell: cb ? cb.cells.headcount : null,
    unmatched: schRows.filter(function (r) { return !r.matched; }).map(function (r) { return r.name; }),
    words: F.schedulersLoaded ? 'Schedulers come from the Schedulers Data upload (or the "Scheduled By" column of a Scheduled & Missed export); a name not on the Agent List is counted as typed and listed as unmatched, never guessed away.'
      : 'Not in the daily files yet: the Scheduled & Missed export has no "Scheduled By" column, so no scheduler is named and nothing is painted here (Spec Kit 081: the Salesforce admin adds it).'
  };
  var pivotScope = function (scope) {
    var all = facts, sl = scope === 'all' ? all : all.filter(function (f) { return f.channel === scope; });
    var rows = personRows(sl, sl, 'scheduler').filter(function (r) { return r.sales > 0; });
    /* THE PIVOT'S GRAND TOTAL — the only thing a scheduler row can honestly be read against, because THERE IS NO
       PER-SCHEDULER TARGET IN ANY SOURCE (spec 072 panel 15 / FR-045: the cycle budget carries a scheduler HEADCOUNT
       and nothing else). The page shows the figures and this average and never invents a target. Attached as a
       property of the returned array so every earlier caller — which reduces, maps or filters it — is unmoved. */
    var t = tallySet(sl, sl);
    t.name = 'All schedulers in this scope'; t.k = 'all'; t.cb = null; t.matched = true;
    t.gwpLost = F.gwpLoaded ? sumGwp(sl, function (f) { return f.st === 'cancelled' || f.st === 'missed'; }) : null;
    t.pct = { fitted: ratio(t.fitted, t.sales), scheduled: ratio(t.scheduled, t.sales), cancelled: ratio(t.cancelled, t.sales), missed: ratio(t.missed, t.sales) };
    rows.all = t; rows.scope = scope;
    rows.label = scope === 'all' ? 'All campaigns' : (CH.labels[scope] || scope);
    rows.words = 'Every percentage is over that scheduler\'s own grand total, as the workbook\'s pivots are. The pivots are '
      + 'all data, whatever the view is set to. There is no per-scheduler target in any source — the cycle '
      + 'budget carries a scheduler headcount and nothing else — so the row above is the scope\'s own average and nothing here is a target.';
    return rows;
  };
  var persons = function (dim, filters) {
    var fl = { from: null, to: null, channel: null, campaign: null }, gi = [opts.filters || {}, filters || {}];
    gi.forEach(function (g) { Object.keys(fl).forEach(function (k) { if (g[k] != null) fl[k] = g[k]; }); });
    var keep = function (f) {
      if (fl.from && f.soldOn < fl.from) return false;
      if (fl.to && f.soldOn > fl.to) return false;
      if (fl.channel && f.channel !== fl.channel) return false;
      if (fl.campaign && f.campaign !== fl.campaign) return false;
      return true;
    };
    var sl = sales.filter(keep), op = open.filter(keep), rows = personRows(sl, op, dim);
    var all = tallySet(sl, op);
    all.gwpLost = F.gwpLoaded ? sumGwp(sl, function (f) { return f.st === 'cancelled' || f.st === 'missed'; }) : null;
    all.name = 'All ' + dim + 's'; all.pct = { fitted: ratio(all.fitted, all.sales), scheduled: ratio(all.scheduled, all.sales), cancelled: ratio(all.cancelled, all.sales), missed: ratio(all.missed, all.sales) };
    var on = Object.keys(fl).filter(function (k) { return fl[k] != null; });
    var dd = R.reports.personDimensions.filter(function (p) { return p.k === dim; })[0] || { label: dim };
    return { dim: dim, label: dd.label, rows: rows, all: all, filters: fl,
      words: dd.label + ' over ' + vd.label + '. Active filters: ' + (on.length ? on.map(function (k) { return k + ' = ' + fl[k]; }).join(', ') : 'none') + '.' };
  };

  /* ---- the three integrity checks: engine verdicts, with the words, never colour alone ---- */
  var ichk = { k17: { got: counts.fitted + counts.scheduled + counts.missed + counts.cancelled, expected: counts.sales },
    k18: { got: bkView.total, expected: counts.scheduled },
    schedulerName: { got: schRows.reduce(function (s, r) { return s + r.sales; }, 0), expected: counts.sales } };
  var integrity = R.integrity.map(function (c) {
    var x = ichk[c.k], diff = x.got - x.expected, pass = diff === 0;
    return { k: c.k, label: c.label, formula: c.formula, cell: c.cell, got: x.got, expected: x.expected, diff: diff, ok: pass,
      verdict: pass ? 'OK' : 'CHECK', words: pass ? c.okWords : fill(c.checkWords, { got: fmtN(x.got), expected: fmtN(x.expected), diff: fmtN(Math.abs(diff)) }) };
  });

  /* ---- where the sources disagree: EXTENDING the 071 accounting, never restarting it (FR-014/015) ---- */
  var dir = {}, dtotal = 0;
  sales.forEach(function (f) { if (f.resultRpt && f.resultRpt !== f.st) { var k = f.resultRpt + ' -> ' + f.st; dir[k] = (dir[k] || 0) + 1; dtotal++; } });
  var uSch = {}, uSel = {};
  sales.forEach(function (f) { if (f.scheduler && !f.schedulerCb) uSch[f.scheduler] = 1; if (f.agent && !f.agentCb) uSel[f.agent] = 1; });
  var disagree = {
    resultApplied: R.disagree.resultApplied,
    resultVsEngine: { total: dtotal, share: ratio(dtotal, counts.sales), byDirection: dir },
    unmatchedSchedulers: Object.keys(uSch).length, unmatchedSellers: Object.keys(uSel).length,
    unmappedCampaigns: unmapped.length, unmappedNames: unmapped.slice(),
    noSaleDay: F.noSaleDay, gwpMissing: F.gwpLoaded ? sales.filter(function (f) { return f.gwp == null; }).length : null,
    carried: R.disagree.carried, words: R.disagree.words
  };

  /* ---- Key Insights: templates filled from the figures above, never hand-written (FR-042/043) ---- */
  var leak = counts.cancelled + counts.missed;
  var ranked = campaigns.filter(function (x) { return x.fitRate != null; });
  var src = {
    conversion: counts.sales > 0 ? { fitRate: rates.fitRate, sales: counts.sales, scheduled: counts.scheduled, schedRate: rates.schedRate } : null,
    leakage: counts.sales > 0 ? { leak: leak, leakRate: ratio(leak, counts.sales), leakGwp: gwp.lost, cancelled: counts.cancelled, missed: counts.missed } : null,
    bestCampaign: null,
    rollovers: rollover.totals.sales > 0 ? { total: rollover.totals.sales, fitted: rollover.totals.fitted, open: rollover.totals.open,
      scheduled: rollover.totals.scheduled, rebook: rollover.totals.cancelled + rollover.totals.missed, gwpOpen: rollover.totals.gwpOpen, cycleFrom: cyc.from } : null
  };
  var insights = [];
  R.insights.templates.forEach(function (t) {
    var v = src[t.id];
    if (t.id === 'bestCampaign') {
      var elig = ranked.filter(function (x) { return x.sales >= t.minSales; });
      if (!elig.length) return;
      var hi = elig.slice().sort(function (a, b) { return b.fitRate - a.fitRate || (a.name < b.name ? -1 : 1); })[0];
      var lo = elig.slice().sort(function (a, b) { return a.fitRate - b.fitRate || (a.name < b.name ? -1 : 1); })[0];
      v = { best: hi.name, bestRate: hi.fitRate, worst: lo.name, worstRate: lo.fitRate, minSales: t.minSales, eligible: elig.length };
    }
    if (!v) return;
    var shown = {};
    Object.keys(v).forEach(function (k) {
      var x = v[k];
      shown[k] = typeof x !== 'number' ? x
        : /Rate|Pct|share/.test(k) ? fmtP(x)
          : /Gwp/.test(k) ? fmtR(x) : fmtN(x);
    });
    insights.push({ id: t.id, template: t.text, cell: t.cell, v: v, text: fill(t.text, shown) });
  });

  var model = {
    view: vd.k, viewLabel: vd.label, viewWords: vd.words, viewRule: vd.dateRule,
    openOutcomesInCycleOnly: !!vd.openOutcomesInCycleOnly,
    period: { key: cyc.key, from: cyc.from, to: cyc.to, asOf: asOf, dataThrough: dataThrough, hrsAsAt: hAsAt },
    dataThrough: dataThrough, dialingDays: dialing, counts: counts, rates: rates, budget: budget, forecast: forecast,
    kpis: kpis, weeks: weeks, weekWords: weekWords, channels: byChannel, campaigns: campaigns, campaignRollups: rollups,
    buckets: bkView.rows, bucketsAll: bkAll.rows, bucketsPastDue: bkView.past, bucketWords: bucketWords,
    breakdown: breakdown, breakdownTotals: breakdownTotals, insights: insights, gwp: gwp, rollover: rollover,
    upcoming: upcoming, schedulers: schedulers, schedulerPivot: pivotScope, persons: persons,
    integrity: integrity, disagree: disagree, prevCycle: prevCycle,
    unmapped: unmapped, unmatched: { schedulers: schedulers.unmatched, sellers: Object.keys(uSel).sort() },
    rulesVersion: R.version
  };
  /* SPEC 073: the workbook tabs (VTWorkbook) need the sale facts behind this model - the drill-down lists them, and the
     per-channel lead time, the person rollover and per-campaign columns count them. They ride as NON-enumerable
     properties, so JSON.stringify of a model (the digest, the export, every test that compares models) is unchanged. */
  Object.defineProperty(model, 'facts', { value: facts, enumerable: false });
  Object.defineProperty(model, 'inView', { value: { sales: sales, open: open }, enumerable: false });
  return model;
}

return {
  VT_RULES: VT_RULES, version: R.version, saHolidaysFor: saHolidaysFor, periods: periods, serialToISO: serialToISO, normCB: normCB,
  detect: detect, isBiFittedName: isBiFittedName, extractDate: extractDate, fileDay: fileDay, biFileKind: biFileKind, parseBi: parseBi, parseBiInactive: parseBiInactive, parseSm: parseSm, parseSchedulers: parseSchedulers, parseRoster: parseRoster,
  normSeller: normSeller, resolveSeller: resolveSeller, leadSourceOf: leadSourceOf, leadGroupOf: leadGroupOf, subOf: subOf,
  emptyBook: emptyBook, merge: merge, reportDerived: reportDerived, bookFromRpc: bookFromRpc, BOOK_COLS: BOOK_COLS, guardUpload: guardUpload, continuesBi: continuesBi,
  cyclesInBook: cyclesInBook, prevCycleFor: prevCycleFor,
  rates: rates, model: model, rangeOf: rangeOf, dashboard: dashboard, cycleBudgetFor: cycleBudgetFor, channelOf: channelOf, rating: rating, driversFor: driversFor, bandOf: bandOf, digest: digest, emptyCyclePayload: emptyCyclePayload, uploadGaps: uploadGaps,
  budgetFor: budgetFor, spdBudget: spdBudget, setCycleTargets: setCycleTargets, cycleTargets: cycleTargets, convTargetFor: convTargetFor, vasOf: vasOf,
  VT_COMM_RULES: VT_COMM_RULES, vtCommPlan: vtCommPlan, vtCommFor: vtCommFor, todayFor: todayFor, tileStatus: tileStatus, ordinal: ordinal, withPrevious: withPrevious
};
});
