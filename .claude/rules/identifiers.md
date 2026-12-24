---
paths:
  - 'lib/{doi,isbn,issn,orcid,phone}*.ts'
  - 'components/**/{doi,isbn,issn,orcid,phone}-*.tsx'
---

# DOI, ISBN, ISSN, ORCID, phone

- **A mask is ENFORCED while typing, never only drawn as a hint** (owner, 2026-10-07):
  ISBN, ISSN, ORCID and phone boxes let through only what fits.
- **ISBN, ISSN and ORCID have a check digit, a DOI has none.** A valid DOI only looks like
  one. None of the checks proves that the publication or profile exists.
- Compare the normalised value (`normalizeDoi`, `normalizeIsbn`, `normalizeIssn`, `normaliseOrcid`),
  because people paste links, prefixes and hyphens.
