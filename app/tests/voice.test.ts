import { describe, expect, it } from 'vitest';
import { voice } from '../src/lib/voice';

describe('memories shown about the person', () => {
  it('names the person where the stored memory says the user', () => {
    expect(voice('The user is taking their sister Maya to Bangkok Garden.', 'Riley'))
      .toBe('Riley is taking their sister Maya to Bangkok Garden.');
    expect(voice("Maya is the user's sister, and the user's birthday is in May.", 'Riley'))
      .toBe('Maya is Riley’s sister, and Riley’s birthday is in May.');
  });

  it('leaves the words alone without a name, and never touches other words', () => {
    expect(voice('The user likes tea.', null)).toBe('The user likes tea.');
    expect(voice('The users group met on Friday.', 'Riley')).toBe('The users group met on Friday.');
    expect(voice('', 'Riley')).toBe('');
  });
});
