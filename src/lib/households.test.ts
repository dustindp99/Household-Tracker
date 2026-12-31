import { errorMessage, inviteLink, inviteMessage } from './households';

jest.mock('./supabase', () => ({ supabase: {} }));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `householdtracker://${path}` }));

describe('errorMessage', () => {
  it('explains known database errors', () => {
    expect(errorMessage({ message: 'owner_cannot_leave' })).toMatch(/Transfer ownership/);
  });

  it('explains a duplicate name', () => {
    expect(errorMessage({ code: '23505', message: 'duplicate key' })).toMatch(/already in use/);
  });

  it('says which spot to rename when deleting one would give two the same name', () => {
    const error = { code: 'P0001', message: 'spot_name_taken', details: 'Fruit drawer' };
    expect(errorMessage(error)).toMatch(/"Fruit drawer".*Rename one of them.*Nothing was changed/);
  });

  it('explains that something was moved or deleted meanwhile', () => {
    expect(errorMessage({ code: '23503', message: 'violates foreign key' })).toMatch(/moved or deleted/);
  });

  it('explains a change that clashed with someone else making one', () => {
    expect(errorMessage({ code: '40P01', message: 'deadlock detected' })).toMatch(/same moment.*Nothing was changed/);
  });

  it('falls back to a generic message without exposing internals', () => {
    expect(errorMessage(new Error('duplicate key value violates constraint'))).toMatch(/try again/);
  });
});

describe('inviteLink', () => {
  it('uses the website when one is configured', () => {
    expect(inviteLink('K7M2QXAB', 'https://example.com/')).toBe('https://example.com/join/K7M2QXAB');
  });

  it('falls back to the app link', () => {
    expect(inviteLink('K7M2QXAB', '')).toBe('householdtracker://join/K7M2QXAB');
  });
});

it('puts both the link and the code in the invite message', () => {
  const message = inviteMessage('Home', 'K7M2QXAB', 'https://example.com/join/K7M2QXAB');
  expect(message).toContain('https://example.com/join/K7M2QXAB');
  expect(message).toContain('K7M2QXAB');
  expect(message).toContain('Home');
});
