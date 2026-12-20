import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const { convert } = createRequire(import.meta.url)('../../public/userscripts/imperial-selection.user.js');

for (const [input, expected] of [
  ['32.1 fl oz', '949.31 mL'],
  ['32.1 Fl. Oz.', '949.31 mL'],
  ['32.1Fl.Oz.', '949.31 mL'],
  ['1floz', '29.574 mL'],
  ['2 U.S. fluid ounces', '59.147 mL'],
  ['½ cup', '118.29 mL'],
  ['1 tbsp.', '14.787 mL'],
  ['1 tsp', '4.9289 mL'],
  ['1 pint', '473.18 mL'],
  ['2 qt', '1.8927 L'],
  ['1 US gal.', '3.7854 L'],
  ['1 oz', '28.35 g'],
  ['1 1/2 pounds', '680.39 g'],
  ['5 lbs.', '2.268 kg'],
  ['−40 °F', '-40 °C'],
  ['212℉', '100 °C'],
  ['32 degrees Fahrenheit', '0 °C'],
  ['1/4 in. x 3 ft.', '6.35 mm × 91.44 cm'],
  ['1/0 oz', null],
  ['1 UK gal', null],
  ['2 oz x 3 ft', null],
  ['1 lb extra', null],
]) {
  test(input, () => assert.equal(convert(input), expected));
}
