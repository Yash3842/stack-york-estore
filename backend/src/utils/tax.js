/** Sales tax by province (HST, or GST + PST/QST combined), as a decimal. */
const TAX_RATES = {
  AB: 0.05, BC: 0.12, MB: 0.12, NB: 0.15, NL: 0.15, NS: 0.14, NT: 0.05,
  NU: 0.05, ON: 0.13, PE: 0.15, QC: 0.14975, SK: 0.11, YT: 0.05,
};

const round2 = (n) => Math.round(n * 100) / 100;

function taxRateFor(province) {
  return TAX_RATES[province] ?? 0.13;
}

module.exports = { TAX_RATES, taxRateFor, round2 };
