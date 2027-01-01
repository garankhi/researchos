import { expect, it } from 'vitest';
import {
  composePrompt,
  promptPrefixLength,
  readPrompt,
} from './assistant-prompt';

it.each([
  ['Method?', false, false, 'Method?'],
  ['Method?', true, false, '/search Method?'],
  ['Method?', false, true, '/nopdf Method?'],
  ['Method?', true, true, '/nopdf /search Method?'],
  ['/nopdf Method?', true, true, '/nopdf Method?'],
  ['/pdf [1] Method?', true, true, '/nopdf /pdf [1] Method?'],
])('stores the composer choices with %s', (content, search, noPdf, sent) => {
  expect(composePrompt(content, { search, noPdf })).toBe(sent);
  expect(readPrompt(sent).noPdf).toBe(noPdf);
  expect(readPrompt(sent).text).not.toMatch(/nopdf/i);
});

it('reserves room for both prefixes', () => {
  const choices = { search: true, noPdf: true };
  expect(composePrompt('Q', choices)).toHaveLength(
    promptPrefixLength(choices) + 1,
  );
});

it('does not hide the word inside a question', () => {
  const text = 'What does /nopdf do?';
  expect(readPrompt(text)).toEqual({ noPdf: false, text });
});
