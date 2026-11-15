const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');

test('ExcelJS exports and reopens extended conditional formatting with patched UUID', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Uji laporan');
  sheet.addRows([['Nominal'], [20000], [50000]]);
  sheet.addConditionalFormatting({ref: 'A2:A3', rules: [{type: 'iconSet', iconSet: '3Stars', cfvo: [{type: 'percent', value: 0}, {type: 'percent', value: 33}, {type: 'percent', value: 67}]}]});
  const bytes = await workbook.xlsx.writeBuffer();
  const restored = new ExcelJS.Workbook();
  await restored.xlsx.load(bytes);
  assert.equal(restored.worksheets[0].getCell('A3').value, 50000);
  assert.equal(restored.worksheets[0].conditionalFormattings[0].rules[0].iconSet, '3Stars');
});
