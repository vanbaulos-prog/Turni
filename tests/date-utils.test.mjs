import test from 'node:test';
import assert from 'node:assert/strict';
import { getContrastColor } from '../src/services/date-utils.js';

function luminance(hex) {
  const rgb = Number.parseInt(hex.replace(/^#/, ''), 16);
  const channels = [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map(value => value / 255);
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const channel = channels[index];
    const linear = channel > 0.04045 ? Math.pow((channel + 0.055) / 1.055, 2.4) : channel / 12.92;
    return sum + weight * linear;
  }, 0);
}

function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('sceglie il testo con il contrasto WCAG maggiore sul colore originale', () => {
  const black = '#000000';
  const white = '#ffffff';
  const cases = [
    ['#000000', white],
    ['#ffffff', black],
    ['#888888', black],
    ['#9b9b9b', black],
    ['#757575', white],
    ['#767676', black],
    ['#f5d76e', black],
    ['#211b29', white],
    ['#800080', white],
    ['#ffff00', black],
    ['#ff0000', black],
    ['#00FF00', black],
    ['008000', white],
    ['#Aa55Ff', black]
  ];

  for (const [background, expected] of cases) {
    const type = Object.freeze({ color: background });
    const foreground = getContrastColor(type.color);
    const ratio = contrast(background, foreground);

    assert.equal(foreground, expected, background);
    assert.ok(ratio >= 4.5, background + ' ha contrasto ' + ratio);
    assert.equal(ratio, Math.max(contrast(background, black), contrast(background, white)), background);
    assert.equal(getContrastColor(background.toUpperCase()), foreground);
    assert.equal(getContrastColor(background.toLowerCase()), foreground);
    assert.equal(type.color, background);
  }
});

test('usa il fallback bianco per colori non validi o non supportati', () => {
  const invalid = [
    '', ' ', '#123', '#1234', '#12345', '#12345678', '#12gg56', '123456\n',
    'transparent', 'rgb(0, 0, 0)', null, undefined, 0, {}
  ];
  for (const value of invalid) {
    assert.equal(getContrastColor(value), '#ffffff');
  }
});
