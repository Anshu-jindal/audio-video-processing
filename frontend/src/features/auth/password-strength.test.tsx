import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { analyzePassword, PasswordStrength } from './password-strength';

const unmet = (password: string, context = {}) =>
  analyzePassword(password, context)
    .checks.filter((check) => !check.met)
    .map((check) => check.key);

describe('analyzePassword', () => {
  it('scores an empty password as 0 with no warnings', () => {
    expect(analyzePassword('')).toMatchObject({ score: 0, warnings: [] });
  });

  it('says how many characters are missing when too short', () => {
    const result = analyzePassword('Abc1!');
    expect(result.score).toBe(1);
    expect(result.label).toBe('Too short — add 5 more characters');
    expect(unmet('Abc1!')).toContain('length');
  });

  it('lists exactly which improvements are missing', () => {
    expect(unmet('lowercaseonly')).toEqual(['case', 'number', 'symbol', 'long']);
    expect(unmet('Mixed Case 2024!')).toEqual([]);
  });

  it('rates a varied, long password as strong', () => {
    expect(analyzePassword('Tr0mbone-Galaxy!').score).toBe(4);
  });

  it('rates a long passphrase well even without symbols', () => {
    expect(analyzePassword('correct horse battery staple').score).toBeGreaterThanOrEqual(3);
  });

  it('warns about guessable patterns and lowers the score', () => {
    const result = analyzePassword('Password1234!');
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/sequences/),
        expect.stringMatching(/common words/),
      ]),
    );
    expect(result.score).toBeLessThan(analyzePassword('Tr0mbone-Gal!').score);
  });

  it('warns when the password contains the name or email', () => {
    const result = analyzePassword('ada-lovelace-99', {
      email: 'ada.l@example.com',
      name: 'Ada Lovelace',
    });
    expect(result.warnings).toContain("Don't include your name or email address");
  });
});

describe('<PasswordStrength>', () => {
  it('shows the label and a checklist of what is missing', () => {
    render(<PasswordStrength password="lowercaseonly" />);

    expect(screen.getByText('Fair')).toBeInTheDocument();
    expect(screen.getByText(/A number/)).toHaveTextContent('missing');
    expect(screen.getByText(/At least 10 characters/)).toHaveTextContent('done');
  });
});
