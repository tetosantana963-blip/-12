/**
 * Security Rules Specification Verification Suite (Dirty Dozen Adversarial Tests)
 * Run against Firebase Emulator Suite when validating rules locally.
 */
export const dirtyDozenCases = [
  { name: 'Shadow Field Injection on Project Create', expected: 'PERMISSION_DENIED', payload: { ownerId: 'userA', title: 'Book', isAdmin: true } },
  { name: 'Identity Spoofing on Project Create', expected: 'PERMISSION_DENIED', payload: { ownerId: 'userB', title: 'Spoofed Book' } },
  { name: 'Unverified Email Write', expected: 'PERMISSION_DENIED', auth: { uid: 'userA', email_verified: false } },
  { name: 'Orphan Subcollection Create', expected: 'PERMISSION_DENIED', path: '/projects/missingProj/pages/p1' },
  { name: 'Cross-Tenant Subcollection Read', expected: 'PERMISSION_DENIED', path: '/projects/userA_proj/sources/s1', caller: 'userB' },
  { name: 'ID Poisoning (>128 chars or invalid chars)', expected: 'PERMISSION_DENIED', path: '/projects/bad$id/pages/p1' },
  { name: 'Timestamp Forgery', expected: 'PERMISSION_DENIED', payload: { createdAt: '2020-01-01T00:00:00Z' } },
  { name: 'Immutable Owner Mutation', expected: 'PERMISSION_DENIED', payload: { ownerId: 'userB' } },
  { name: 'Terminal State Bypass after finalized', expected: 'PERMISSION_DENIED', path: '/projects/finalizedProj' },
  { name: 'PII Blanket Read on Users', expected: 'PERMISSION_DENIED', path: '/users/userA', caller: 'userB' },
  { name: 'Unbounded Footnotes Array Exhaustion', expected: 'PERMISSION_DENIED', payload: { footnotesCount: 100 } },
  { name: 'Blanket Collection Scraping without ownerId filter', expected: 'PERMISSION_DENIED', operation: 'list', path: '/projects' }
];
