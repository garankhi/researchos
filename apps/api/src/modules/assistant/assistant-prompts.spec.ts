import { describe, expect, it } from 'vitest';
import { answerLanguage } from './assistant-prompts.js';

describe('answerLanguage', () => {
  it.each([
    'Tôi cần nhà nghiên cứu chuyên về âm sinh học.',
    'SolarGlass xuất bản năm nào?',
    // Decomposed marks, as some keyboards send them.
    'SolarGlass xuất bản năm nào?'.normalize('NFD'),
  ])('names Vietnamese for %s', (question) => {
    expect(answerLanguage(question)).toBe('Vietnamese');
  });

  it.each([
    'Find the papers by Nguyễn Văn Đức from Đà Nẵng.',
    'Which paper covers phở recipes?',
    'Quelle étude a été publiée après 2021 à Orléans ?',
    'Quais são os trabalhos sobre inundações?',
    'tim ho so an lumen',
  ])('leaves the language to the model for %s', (question) => {
    expect(answerLanguage(question)).toBeUndefined();
  });
});
