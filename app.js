/*!
 * 스마트 계산기 (smart-calc-kr) — 직장인·투자자를 위한 금융 계산기
 * 모든 계산은 브라우저에서만 실행되며, 어떤 입력값도 서버로 전송되지 않습니다.
 */
(function (root, factory) {
  var api = factory();
  root.SmartCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ------------------------------------------------------------------
   * 2026년 기준 공통 상수
   * ------------------------------------------------------------------ */
  var RATE = {
    pension: 0.0475,            // 국민연금 근로자 부담 4.75% (총 9.5%)
    health: 0.03595,            // 건강보험 근로자 부담 3.595% (총 7.19%)
    longTermCareOfHealth: 0.1314, // 장기요양보험 = 건강보험료 × 13.14%
    employment: 0.009,          // 고용보험(실업급여) 근로자 부담 0.9%
    dividendTax: 0.154,         // 배당소득세 15.4% (소득세 14% + 지방소득세 1.4%)
    localIncomeTax: 0.1         // 지방소득세 = 소득세 × 10%
  };
  var PENSION_BASE_MIN = 410000;      // 기준소득월액 하한
  var PENSION_BASE_MAX = 6590000;     // 기준소득월액 상한 (2026.7~2027.6)
  var MEAL_FREE_LIMIT = 200000;       // 식대 비과세 한도 (월 20만원)
  var PERSONAL_DEDUCTION = 1500000;   // 기본공제 1인당 150만원
  var STANDARD_TAX_CREDIT = 130000;   // 표준세액공제 13만원 (산출세액에서 공제)

  // 해외주식 양도소득세 (2026년)
  var OVERSEAS_DEDUCTION = 2500000;   // 양도소득 기본공제 (국내·국외주식 합산 연 250만원)
  var OVERSEAS_RATE = 0.20;           // 국외주식 양도소득세율 20%
  var OVERSEAS_LOCAL_RATE = 0.10;     // 지방소득세 = 양도소득세 × 10%

  // 종합소득세 기본세율 (2026년)
  var TAX_BRACKETS = [
    { upTo: 14000000, rate: 0.06, progressive: 0 },
    { upTo: 50000000, rate: 0.15, progressive: 1260000 },
    { upTo: 88000000, rate: 0.24, progressive: 5760000 },
    { upTo: 150000000, rate: 0.35, progressive: 15440000 },
    { upTo: 300000000, rate: 0.38, progressive: 19940000 },
    { upTo: 500000000, rate: 0.40, progressive: 25940000 },
    { upTo: 1000000000, rate: 0.42, progressive: 35940000 },
    { upTo: Infinity, rate: 0.45, progressive: 65940000 }
  ];

  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function clamp(v, min, max) { return Math.min(Math.max(v, min), max); }
  function roundWon(v) { return Math.round(v); }

  /* ------------------------------------------------------------------
   * 1. 평단가 / 물타기
   * ------------------------------------------------------------------ */
  function avgPrice(input) {
    var qty = Math.max(0, num(input.qty));
    var price = Math.max(0, num(input.price));
    var addQty = Math.max(0, num(input.addQty));
    var addPrice = Math.max(0, num(input.addPrice));
    var current = Math.max(0, num(input.current));

    var oldAmount = qty * price;
    var addAmount = addQty * addPrice;
    var totalQty = qty + addQty;
    var totalAmount = oldAmount + addAmount;
    var newAvg = totalQty > 0 ? totalAmount / totalQty : 0;
    var basePrice = current > 0 ? current : addPrice;

    var changeWon = qty > 0 && addQty > 0 ? newAvg - price : 0;
    var changePct = price > 0 && qty > 0 ? (newAvg / price - 1) * 100 : 0;
    var breakevenRate = basePrice > 0 ? (newAvg / basePrice - 1) * 100 : 0;
    var evalAmount = totalQty * basePrice;
    var profit = current > 0 ? evalAmount - totalAmount : 0;
    var profitRate = current > 0 && totalAmount > 0 ? (evalAmount / totalAmount - 1) * 100 : 0;

    return {
      oldAmount: oldAmount,
      addAmount: addAmount,
      totalAmount: totalAmount,
      totalQty: totalQty,
      newAvg: newAvg,
      changeWon: changeWon,
      changePct: changePct,
      basePrice: basePrice,
      breakevenRate: breakevenRate,
      evalAmount: evalAmount,
      profit: profit,
      profitRate: profitRate,
      hasCurrent: current > 0
    };
  }

  /* ------------------------------------------------------------------
   * 2. 연봉 실수령액
   * ------------------------------------------------------------------ */
  function earnedIncomeDeduction(gross) {
    if (gross <= 5000000) return gross * 0.7;
    if (gross <= 15000000) return 3500000 + (gross - 5000000) * 0.4;
    if (gross <= 45000000) return 7500000 + (gross - 15000000) * 0.15;
    if (gross <= 100000000) return 12000000 + (gross - 45000000) * 0.05;
    return Math.min(20000000, 14750000 + (gross - 100000000) * 0.02);
  }

  function bracketTax(taxBase) {
    if (taxBase <= 0) return 0;
    for (var i = 0; i < TAX_BRACKETS.length; i++) {
      var b = TAX_BRACKETS[i];
      if (taxBase <= b.upTo) return taxBase * b.rate - b.progressive;
    }
    return 0;
  }

  function earnedIncomeTaxCredit(calculatedTax, gross) {
    if (calculatedTax <= 0) return 0;
    var credit = calculatedTax <= 1300000
      ? calculatedTax * 0.55
      : 715000 + (calculatedTax - 1300000) * 0.3;
    var limit;
    if (gross <= 33000000) limit = 740000;
    else if (gross <= 70000000) limit = Math.max(660000, 740000 - (gross - 33000000) * 0.008);
    else if (gross <= 120000000) limit = Math.max(500000, 660000 - (gross - 70000000) * 0.5);
    else limit = Math.max(200000, 500000 - (gross - 120000000) * 0.5);
    return Math.min(credit, limit);
  }

  function salary(input) {
    var annual = Math.max(0, num(input.annual));
    var meal = clamp(num(input.meal), 0, MEAL_FREE_LIMIT);
    var dependents = Math.max(1, Math.round(num(input.dependents) || 1));

    var nonTaxable = meal * 12;
    var gross = Math.max(0, annual - nonTaxable);
    var monthlyGross = gross / 12;

    var pensionBase = clamp(monthlyGross, PENSION_BASE_MIN, PENSION_BASE_MAX);
    var pension = pensionBase * RATE.pension;
    var health = monthlyGross * RATE.health;
    var ltc = health * RATE.longTermCareOfHealth;
    var employment = monthlyGross * RATE.employment;
    var insuranceMonth = pension + health + ltc + employment;
    var insuranceYear = insuranceMonth * 12;

    var deduction = earnedIncomeDeduction(gross);
    var personal = dependents * PERSONAL_DEDUCTION;
    var pensionYear = pension * 12; // 연금보험료공제: 근로자 부담 국민연금만
    var taxBase = Math.max(0, gross - deduction - personal - pensionYear);
    var calculated = bracketTax(taxBase);
    var credit = earnedIncomeTaxCredit(calculated, gross);
    var incomeTax = Math.max(0, calculated - credit - STANDARD_TAX_CREDIT);
    var localTax = incomeTax * RATE.localIncomeTax;

    var totalDeduction = insuranceYear + incomeTax + localTax;
    var netYear = Math.max(0, annual - totalDeduction);

    return {
      annual: annual,
      nonTaxable: nonTaxable,
      gross: gross,
      monthlyGross: monthlyGross,
      pension: pension,
      health: health,
      ltc: ltc,
      employment: employment,
      insuranceMonth: insuranceMonth,
      insuranceYear: insuranceYear,
      pensionYear: pensionYear,
      earnedDeduction: deduction,
      personalDeduction: personal,
      taxBase: taxBase,
      calculatedTax: calculated,
      taxCredit: credit,
      incomeTax: incomeTax,
      localTax: localTax,
      totalDeduction: totalDeduction,
      netYear: netYear,
      netMonth: netYear / 12,
      incomeTaxMonth: incomeTax / 12,
      localTaxMonth: localTax / 12
    };
  }

  /* ------------------------------------------------------------------
   * 3. 배당금
   * ------------------------------------------------------------------ */
  function dividend(input) {
    var gross = 0, invested = 0, yieldPct = 0, shares = 0, price = 0, dps = 0;

    if (input.mode === 'shares') {
      price = Math.max(0, num(input.price));
      shares = Math.max(0, num(input.shares));
      dps = Math.max(0, num(input.dps));
      invested = price * shares;
      gross = shares * dps;
      yieldPct = price > 0 ? (dps / price) * 100 : 0;
    } else {
      invested = Math.max(0, num(input.amount));
      yieldPct = Math.max(0, num(input.yieldPct));
      gross = invested * (yieldPct / 100);
    }

    var tax = gross * RATE.dividendTax;
    var net = gross - tax;

    return {
      invested: invested,
      yieldPct: yieldPct,
      grossYear: gross,
      grossMonth: gross / 12,
      tax: tax,
      netYear: net,
      netMonth: net / 12,
      price: price,
      shares: shares,
      dps: dps
    };
  }

  /* ------------------------------------------------------------------
   * 4. 해외주식 양도소득세
   * ------------------------------------------------------------------ */
  function overseasTax(input) {
    var gain = num(input.gain);            // 연간 양도차익 (손익통산 후, 원화 환산)
    var cost = Math.max(0, num(input.cost));
    var income = gain - cost;              // 양도소득금액
    var base = Math.max(0, income - OVERSEAS_DEDUCTION);
    var deduction = income > 0 ? Math.min(OVERSEAS_DEDUCTION, income) : 0;
    var incomeTax = base * OVERSEAS_RATE;
    var localTax = incomeTax * OVERSEAS_LOCAL_RATE;
    var totalTax = incomeTax + localTax;

    return {
      gain: gain,
      cost: cost,
      income: income,
      deduction: deduction,
      base: base,
      incomeTax: incomeTax,
      localTax: localTax,
      totalTax: totalTax,
      net: gain - cost - totalTax,
      effectiveRate: gain > 0 ? (totalTax / gain) * 100 : 0,
      isLoss: income < 0,
      taxable: base > 0
    };
  }

  /* ------------------------------------------------------------------
   * 5. 복리·적립식 투자 수익률
   * ------------------------------------------------------------------ */
  function compound(input) {
    var initial = Math.max(0, num(input.initial));
    var monthly = Math.max(0, num(input.monthly));
    var ratePct = Math.max(0, num(input.rate));
    var years = clamp(Math.round(num(input.years)), 0, 60);
    var months = years * 12;
    var r = ratePct / 100 / 12;

    var balance = initial;
    var rows = [];
    for (var y = 1; y <= years; y++) {
      for (var m = 0; m < 12; m++) balance = balance * (1 + r) + monthly;
      var paid = initial + monthly * 12 * y;
      rows.push({ year: y, paid: paid, balance: balance, profit: balance - paid });
    }

    var totalPaid = initial + monthly * months;
    var profit = balance - totalPaid;

    return {
      initial: initial,
      monthly: monthly,
      monthlyTotal: monthly * months,
      ratePct: ratePct,
      years: years,
      months: months,
      finalBalance: balance,
      totalPaid: totalPaid,
      profit: profit,
      returnPct: totalPaid > 0 ? (profit / totalPaid) * 100 : 0,
      multiple: totalPaid > 0 ? balance / totalPaid : 0,
      rows: rows
    };
  }

  /* ------------------------------------------------------------------
   * 6. 대출이자
   * ------------------------------------------------------------------ */
  function loan(input) {
    var principal = Math.max(0, num(input.principal));
    var ratePct = Math.max(0, num(input.rate));
    var months = Math.max(1, Math.round(num(input.months)));
    var r = ratePct / 100 / 12;
    var method = input.method || 'equalPayment';
    var monthly = 0, first = 0, last = 0, totalInterest = 0, totalPayment = 0;

    if (method === 'equalPrincipal') {
      var principalPart = principal / months;
      totalInterest = principal * r * (months + 1) / 2;
      totalPayment = principal + totalInterest;
      first = principalPart + principal * r;
      last = principalPart + principalPart * r;
      monthly = totalPayment / months;
    } else if (method === 'interestOnly') {
      totalInterest = principal * r * months;
      totalPayment = principal + totalInterest;
      monthly = principal * r;
      first = monthly;
      last = principal + monthly;
    } else {
      if (r === 0) {
        monthly = principal / months;
      } else {
        var factor = Math.pow(1 + r, months);
        monthly = principal * r * factor / (factor - 1);
      }
      totalPayment = monthly * months;
      totalInterest = totalPayment - principal;
      first = monthly;
      last = monthly;
    }

    return {
      principal: principal,
      ratePct: ratePct,
      months: months,
      method: method,
      monthly: monthly,
      first: first,
      last: last,
      totalInterest: totalInterest,
      totalPayment: totalPayment,
      interestRatio: principal > 0 ? (totalInterest / principal) * 100 : 0
    };
  }

  /* ------------------------------------------------------------------
   * 7. 퇴직금
   * ------------------------------------------------------------------ */
  function parseDate(value) {
    if (!value) return null;
    var parts = String(value).split('-');
    if (parts.length !== 3) return null;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
  }

  function daysBetweenInclusive(start, end) {
    var a = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
    var b = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
    return Math.floor((b - a) / 86400000) + 1;
  }

  function severance(input) {
    var start = parseDate(input.start);
    var end = parseDate(input.end);
    var monthlyPay = Math.max(0, num(input.pay));
    var annualBonus = Math.max(0, num(input.bonus));

    var days = 0;
    if (start && end && end >= start) days = daysBetweenInclusive(start, end);

    var monthAvgPay = monthlyPay + annualBonus / 12;
    // 최근 3개월 임금총액 ÷ 3개월 일수(91일) = 1일 평균임금 (근사치)
    var dailyAvg = monthAvgPay * 3 / 91;
    var retirementPay = dailyAvg * 30 * days / 365;

    var error = null;
    if (!start || !end) error = 'missing';
    else if (end < start) error = 'order';
    else if (days > 365 * 60) error = 'tooLong';

    return {
      days: days,
      years: days / 365,
      monthAvgPay: monthAvgPay,
      dailyAvg: dailyAvg,
      pay: error ? 0 : retirementPay,
      eligible: days >= 365,
      monthlyEquivalent: days > 0 ? retirementPay / (days / 30.4167) : 0,
      error: error
    };
  }

  return {
    RATE: RATE,
    avgPrice: avgPrice,
    salary: salary,
    dividend: dividend,
    overseasTax: overseasTax,
    compound: compound,
    loan: loan,
    severance: severance,
    earnedIncomeDeduction: earnedIncomeDeduction,
    bracketTax: bracketTax,
    earnedIncomeTaxCredit: earnedIncomeTaxCredit,
    daysBetweenInclusive: daysBetweenInclusive,
    num: num
  };
});

/* ------------------------------------------------------------------
 * 화면 연결 (브라우저에서만 동작)
 * ------------------------------------------------------------------ */
(function () {
  if (typeof document === 'undefined') return;
  var C = window.SmartCalc;
  if (!C) return;

  function $(id) { return document.getElementById(id); }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function setClass(id, cls) { var el = $(id); if (el) el.className = cls; }
  function won(v) { return Math.round(v).toLocaleString('ko-KR') + '원'; }
  function signedWon(v) { return (v > 0 ? '+' : '') + Math.round(v).toLocaleString('ko-KR') + '원'; }
  function pct(v, digits) { return (v > 0 ? '+' : '') + v.toFixed(digits === undefined ? 2 : digits) + '%'; }
  function read(id) { var el = $(id); return el ? C.num(el.value) : 0; }
  function readText(id) { var el = $(id); return el ? el.value : ''; }
  function hasValue(id) { var el = $(id); return !!(el && String(el.value).trim() !== ''); }
  function dash() { return '—'; }

  /* 금액 입력: 입력 중에는 그대로, 포커스를 벗어나면 천 단위 콤마 */
  function bindCommaInputs(scope) {
    var inputs = (scope || document).querySelectorAll('input[data-comma]');
    for (var i = 0; i < inputs.length; i++) {
      (function (el) {
        el.addEventListener('focus', function () {
          el.value = String(el.value).replace(/,/g, '');
        });
        el.addEventListener('blur', function () {
          var n = C.num(el.value);
          el.value = el.value.trim() === '' ? '' : n.toLocaleString('ko-KR');
        });
      })(inputs[i]);
    }
  }

  /* ---------------- 1. 평단가 / 물타기 ---------------- */
  function updateAvg() {
    if (!hasValue('avg-qty') && !hasValue('avg-add-qty')) {
      setText('avg-new', dash());
      setText('avg-new-sub', '수량을 입력해 주세요');
      ['avg-old', 'avg-add', 'avg-total', 'avg-qty-total', 'avg-change', 'avg-breakeven', 'avg-eval', 'avg-pl']
        .forEach(function (id) { setText(id, dash()); });
      return;
    }
    var r = C.avgPrice({
      qty: read('avg-qty'),
      price: read('avg-price'),
      addQty: read('avg-add-qty'),
      addPrice: read('avg-add-price'),
      current: read('avg-current')
    });

    setText('avg-new', r.totalQty > 0 ? won(r.newAvg) : dash());
    setText('avg-new-sub', r.totalQty > 0
      ? '총 ' + r.totalQty.toLocaleString('ko-KR') + '주 · 총 투자금 ' + won(r.totalAmount)
      : '수량을 입력해 주세요');
    setText('avg-old', won(r.oldAmount));
    setText('avg-add', won(r.addAmount));
    setText('avg-total', won(r.totalAmount));
    setText('avg-qty-total', r.totalQty.toLocaleString('ko-KR') + '주');

    if (r.changeWon !== 0 || (r.changePct !== 0)) {
      setText('avg-change', signedWon(r.changeWon) + ' (' + pct(r.changePct) + ')');
      setClass('avg-change', 'value ' + (r.changeWon < 0 ? 'good' : 'bad'));
    } else {
      setText('avg-change', '—');
      setClass('avg-change', 'value');
    }

    setText('avg-base-label', r.hasCurrent ? '현재가 기준 본전 회복 필요 상승률' : '추가 매수 단가 기준 본전 회복 필요 상승률');
    setText('avg-breakeven', r.basePrice > 0 ? pct(r.breakevenRate) : dash());
    setClass('avg-breakeven', 'value strong ' + (r.breakevenRate <= 0 ? 'good' : 'warn'));

    if (r.hasCurrent) {
      setText('avg-eval', won(r.evalAmount));
      setText('avg-pl', signedWon(r.profit) + ' (' + pct(r.profitRate) + ')');
      setClass('avg-pl', 'value ' + (r.profit >= 0 ? 'good' : 'bad'));
    } else {
      setText('avg-eval', '현재가 입력 시 표시');
      setText('avg-pl', dash());
      setClass('avg-pl', 'value');
    }
  }

  /* ---------------- 2. 연봉 실수령액 ---------------- */
  function updateSalary() {
    if (!hasValue('sal-annual')) return;
    var r = C.salary({
      annual: read('sal-annual'),
      meal: hasValue('sal-meal') ? read('sal-meal') : 200000,
      dependents: hasValue('sal-deps') ? read('sal-deps') : 1
    });

    setText('sal-net-month', won(r.netMonth));
    setText('sal-net-year', '연 실수령액 ' + won(r.netYear) + ' · 월 급여(세전) ' + won(r.annual / 12));
    setText('sal-pension', won(r.pension));
    setText('sal-health', won(r.health));
    setText('sal-ltc', won(r.ltc));
    setText('sal-employment', won(r.employment));
    setText('sal-insurance', won(r.insuranceMonth));
    setText('sal-income-tax', won(r.incomeTaxMonth));
    setText('sal-local-tax', won(r.localTaxMonth));
    setText('sal-total-deduct', won(r.insuranceMonth + r.incomeTax / 12 + r.localTax / 12));
    setText('sal-taxbase', won(r.taxBase));
    setText('sal-nontax', won(r.nonTaxable));
    setText('sal-total-tax', won(r.incomeTax + r.localTax));
  }

  /* ---------------- 3. 배당금 ---------------- */
  var divMode = 'amount';
  function updateDividend() {
    var r;
    if (divMode === 'shares') {
      if (!hasValue('div-shares')) return;
      r = C.dividend({ mode: 'shares', price: read('div-price'), shares: read('div-shares'), dps: read('div-dps') });
      setText('div-invested-label', '평가금액(주가 × 보유수량)');
      setText('div-invested', won(r.invested));
    } else {
      if (!hasValue('div-amount')) return;
      r = C.dividend({ mode: 'amount', amount: read('div-amount'), yieldPct: read('div-yield-input') });
      setText('div-invested-label', '투자금액');
      setText('div-invested', won(r.invested));
    }

    setText('div-net-year', won(r.netYear));
    setText('div-net-year-sub', '세전 ' + won(r.grossYear) + ' · 배당수익률 ' + r.yieldPct.toFixed(2) + '%');
    setText('div-gross-year', won(r.grossYear));
    setText('div-gross-month', won(r.grossMonth));
    setText('div-tax', won(r.tax));
    setText('div-net-month', won(r.netMonth));
    setText('div-yield-out', r.yieldPct.toFixed(2) + '%');
  }

  function setDivMode(mode) {
    divMode = mode;
    var tabs = document.querySelectorAll('[data-div-mode]');
    for (var i = 0; i < tabs.length; i++) {
      var isActive = tabs[i].getAttribute('data-div-mode') === mode;
      tabs[i].classList.toggle('is-active', isActive);
      tabs[i].setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
    var amountFields = document.querySelectorAll('[data-div-fields="amount"]');
    var shareFields = document.querySelectorAll('[data-div-fields="shares"]');
    for (var j = 0; j < amountFields.length; j++) amountFields[j].hidden = mode !== 'amount';
    for (var k = 0; k < shareFields.length; k++) shareFields[k].hidden = mode !== 'shares';
    updateDividend();
  }

  /* ---------------- 4. 해외주식 양도소득세 ---------------- */
  function updateOverseas() {
    if (!hasValue('ot-gain')) {
      setText('ot-tax-total', dash());
      setText('ot-tax-sub', '연간 양도차익을 입력해 주세요');
      ['ot-gain-out', 'ot-cost-out', 'ot-income', 'ot-deduction', 'ot-base', 'ot-income-tax', 'ot-local-tax', 'ot-net', 'ot-effective']
        .forEach(function (id) { setText(id, dash()); });
      setClass('ot-net', 'value strong');
      return;
    }

    var r = C.overseasTax({ gain: read('ot-gain'), cost: read('ot-cost') });

    setText('ot-tax-total', won(r.totalTax));
    setText('ot-tax-sub', r.isLoss
      ? '연간 손실 — 납부할 세액 없음'
      : !r.taxable
        ? '기본공제 250만원 이내 — 납부할 세액 없음 (신고 의무는 있음)'
        : '과세표준 ' + won(r.base) + ' × 22%');
    setText('ot-gain-out', won(r.gain));
    setText('ot-cost-out', won(r.cost));
    setText('ot-income', signedWon(r.income));
    setText('ot-deduction', won(r.deduction));
    setText('ot-base', won(r.base));
    setText('ot-income-tax', won(r.incomeTax));
    setText('ot-local-tax', won(r.localTax));
    setText('ot-net', signedWon(r.net));
    setClass('ot-net', 'value strong ' + (r.net >= 0 ? 'good' : 'bad'));
    setText('ot-effective', r.gain > 0 ? r.effectiveRate.toFixed(2) + '%' : dash());
  }

  /* ---------------- 5. 복리·적립식 ---------------- */
  function updateCompound() {
    var r = C.compound({
      initial: read('cp-initial'),
      monthly: read('cp-monthly'),
      rate: read('cp-rate'),
      years: read('cp-years')
    });

    setText('cp-final', won(r.finalBalance));
    setText('cp-final-sub', r.totalPaid > 0
      ? '총 납입 ' + won(r.totalPaid) + ' · ' + r.years + '년(' + r.months + '개월) 후'
      : '초기 투자금과 월 적립액을 입력해 주세요');
    setText('cp-initial-out', won(r.initial));
    setText('cp-monthly-total', won(r.monthlyTotal));
    setText('cp-total-paid', won(r.totalPaid));
    setText('cp-profit', signedWon(r.profit));
    setClass('cp-profit', 'value ' + (r.profit >= 0 ? 'good' : 'bad'));
    setText('cp-return', pct(r.returnPct));
    setClass('cp-return', 'value ' + (r.returnPct >= 0 ? 'good' : 'bad'));
    setText('cp-multiple', r.multiple > 0 ? r.multiple.toFixed(2) + '배' : dash());

    var body = $('cp-table-body');
    if (body) {
      var html = '';
      for (var i = 0; i < r.rows.length; i++) {
        var row = r.rows[i];
        html += '<tr><td>' + row.year + '년</td>'
          + '<td>' + Math.round(row.paid).toLocaleString('ko-KR') + '</td>'
          + '<td>' + Math.round(row.balance).toLocaleString('ko-KR') + '</td>'
          + '<td>' + (row.profit > 0 ? '+' : '') + Math.round(row.profit).toLocaleString('ko-KR') + '</td></tr>';
      }
      body.innerHTML = html || '<tr><td colspan="4">투자 기간을 1년 이상 입력해 주세요</td></tr>';
    }
  }

  /* ---------------- 6. 대출이자 ---------------- */
  function loanMonths() {
    var term = read('ln-term');
    var unit = readText('ln-unit');
    return unit === 'year' ? term * 12 : term;
  }
  function updateLoan() {
    if (!hasValue('ln-principal')) return;
    var months = loanMonths();
    if (months <= 0) {
      setText('ln-monthly', dash());
      return;
    }
    var method = readText('ln-method') || 'equalPayment';
    var r = C.loan({ principal: read('ln-principal'), rate: read('ln-rate'), months: months, method: method });

    var methodName = method === 'equalPrincipal' ? '원금균등분할상환'
      : method === 'interestOnly' ? '만기일시상환' : '원리금균등분할상환';
    setText('ln-monthly', won(method === 'equalPrincipal' ? r.first : r.monthly));
    setText('ln-monthly-label', method === 'equalPrincipal' ? '첫 달 상환액' : method === 'interestOnly' ? '월 이자' : '월 상환액');
    setText('ln-monthly-sub', methodName + ' · ' + r.months.toLocaleString('ko-KR') + '개월');
    setText('ln-first', won(r.first));
    setText('ln-last', won(r.last));
    setText('ln-interest', won(r.totalInterest));
    setText('ln-total', won(r.totalPayment));
    setText('ln-ratio', r.interestRatio.toFixed(1) + '%');
    setText('ln-principal-out', won(r.principal));
    setText('ln-rate-out', r.ratePct.toFixed(2) + '%');
  }

  /* ---------------- 7. 퇴직금 ---------------- */
  function fmtDate(d) {
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }
  function updateSeverance() {
    if (!hasValue('sv-pay')) return;
    var startVal = readText('sv-start');
    var endVal = readText('sv-end');
    var r = C.severance({ start: startVal, end: endVal, pay: read('sv-pay'), bonus: read('sv-bonus') });

    if (r.error) {
      setText('sv-result', dash());
      setText('sv-result-sub', r.error === 'order' ? '퇴사일이 입사일보다 빠릅니다'
        : r.error === 'tooLong' ? '근속기간을 확인해 주세요 (60년 초과)'
        : '입사일과 퇴사일을 입력해 주세요');
      ['sv-days', 'sv-years', 'sv-daily', 'sv-month-avg', 'sv-eligibility'].forEach(function (id) { setText(id, dash()); });
      setClass('sv-eligibility', 'value');
      return;
    }

    setText('sv-result', won(r.pay));
    if (r.days > 0) {
      var years = Math.floor(r.days / 365);
      var restDays = r.days % 365;
      var months = Math.floor(restDays / 30.4167);
      setText('sv-result-sub', '근속 ' + years + '년 ' + months + '개월 (' + r.days.toLocaleString('ko-KR') + '일)');
    } else {
      setText('sv-result-sub', '입사일과 퇴사일을 입력해 주세요');
    }
    setText('sv-days', r.days > 0 ? r.days.toLocaleString('ko-KR') + '일' : dash());
    setText('sv-years', r.days > 0 ? r.years.toFixed(2) + '년' : dash());
    setText('sv-daily', r.days > 0 ? won(r.dailyAvg) : dash());
    setText('sv-month-avg', r.days > 0 ? won(r.monthAvgPay) : dash());
    setText('sv-eligibility', r.days > 0 ? (r.eligible ? '지급 대상 (1년 이상 근속)' : '1년 미만 근속 — 법정 퇴직금 지급 대상 아님') : dash());
    setClass('sv-eligibility', 'value ' + (r.days > 0 && !r.eligible ? 'warn' : ''));
  }

  /* ---------------- 공통 바인딩 ---------------- */
  function bind(ids, handler) {
    ids.forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    });
  }

  function init() {
    bindCommaInputs(document);
    bind(['avg-qty', 'avg-price', 'avg-add-qty', 'avg-add-price', 'avg-current'], updateAvg);
    bind(['sal-annual', 'sal-meal', 'sal-deps'], updateSalary);
    bind(['div-amount', 'div-yield-input', 'div-price', 'div-shares', 'div-dps'], updateDividend);
    bind(['ot-gain', 'ot-cost'], updateOverseas);
    bind(['cp-initial', 'cp-monthly', 'cp-rate', 'cp-years'], updateCompound);
    bind(['ln-principal', 'ln-rate', 'ln-term', 'ln-unit', 'ln-method'], updateLoan);
    bind(['sv-start', 'sv-end', 'sv-pay', 'sv-bonus'], updateSeverance);

    var tabs = document.querySelectorAll('[data-div-mode]');
    for (var i = 0; i < tabs.length; i++) {
      (function (tab) {
        tab.addEventListener('click', function () { setDivMode(tab.getAttribute('data-div-mode')); });
      })(tabs[i]);
    }

    var forms = document.querySelectorAll('form.calc-form');
    for (var f = 0; f < forms.length; f++) {
      forms[f].addEventListener('submit', function (e) { e.preventDefault(); });
    }

    var resets = document.querySelectorAll('[data-reset]');
    for (var r = 0; r < resets.length; r++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var form = btn.closest('form');
          if (!form) return;
          form.reset();
          var target = btn.getAttribute('data-reset');
          if (target === 'avg') updateAvg();
          if (target === 'salary') updateSalary();
          if (target === 'dividend') updateDividend();
          if (target === 'overseas') updateOverseas();
          if (target === 'compound') updateCompound();
          if (target === 'loan') updateLoan();
          if (target === 'severance') updateSeverance();
          if (target === 'severance') {
            setText('sv-result', dash());
            setText('sv-result-sub', '입사일과 퇴사일을 입력해 주세요');
            ['sv-days', 'sv-years', 'sv-daily', 'sv-month-avg', 'sv-eligibility'].forEach(function (id) { setText(id, dash()); });
          }
        });
      })(resets[r]);
    }

    // 퇴사일이 비어 있으면 오늘 날짜로 채운다
    var endEl = $('sv-end');
    if (endEl && !endEl.value) {
      var now = new Date();
      var mm = String(now.getMonth() + 1);
      var dd = String(now.getDate());
      endEl.value = now.getFullYear() + '-' + (mm.length < 2 ? '0' + mm : mm) + '-' + (dd.length < 2 ? '0' + dd : dd);
    }

    // 첫 계산: 예시 값이 채워진 계산기는 바로 결과를 보여 준다
    updateAvg();
    updateSalary();
    updateDividend();
    updateOverseas();
    updateCompound();
    updateLoan();
    updateSeverance();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // 연도 표기 (푸터 등)
  window.addEventListener('DOMContentLoaded', function () {
    var y = document.getElementById('year');
    if (y) y.textContent = String(new Date().getFullYear());
  });
})();
