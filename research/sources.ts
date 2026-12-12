/** Where the research engine is allowed to read from. Anything else is never fetched. */
export const ALLOWED_HOSTS = [
  'www.ebi.ac.uk', 'europepmc.org',            // Europe PMC (EMBL-EBI): peer-reviewed literature, EU-hosted
  'www.efsa.europa.eu', 'efsa.onlinelibrary.wiley.com', // EFSA
  'eur-lex.europa.eu',                          // EU law
  'www.bfr.bund.de', 'www.anses.fr', 'www.aesan.gob.es', // national agencies
];

export type Tier = 'A' | 'B' | 'C';

/** Europe PMC searches (open access only). Reviews and guidelines rank first. */
export const QUERIES = [
  '"histamine intolerance" AND (diet OR food) AND (REVIEW OR guideline)',
  '"histamine content" AND (foods OR foodstuffs)',
  '"biogenic amines" AND histamine AND (cheese OR "fermented foods")',
  '"biogenic amines" AND histamine AND (fish OR "fishery products")',
  'histamine AND (wine OR beer) AND "biogenic amines"',
  '"histamine liberators" OR "histamine-releasing foods"',
  '"diamine oxidase" AND (inhibitor OR inhibition) AND (food OR alcohol OR drugs)',
  '"low-histamine diet"',
  'histamine AND vegetables AND (tomato OR spinach OR eggplant OR avocado)',
];
