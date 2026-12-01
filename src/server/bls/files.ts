/** Files in https://download.bls.gov/pub/time.series/ln/ (see ln.txt section 2). */
export const BLS_BASE_URL = "https://download.bls.gov/pub/time.series/ln/";

/** Mapping (dimension) files: `ln.<name>` with `<name>_code` / `<name>_text` columns. */
export const MAPPING_FILES = [
  "absn", "activity", "ages", "born", "cert", "chld", "class", "disa", "duration",
  "education", "entr", "expr", "footnote", "hheader", "hour", "indy", "jdes", "lfst",
  "look", "mari", "mjhs", "occupation", "orig", "pcts", "periodicity", "race", "rjnw",
  "rnlf", "rwns", "seasonal", "seek", "sexs", "tdat", "tlwk", "vets", "wkst",
] as const;

export const SERIES_FILE = "ln.series";
export const DATA_FILE = "ln.data.1.AllData";
export const ASPECT_FILE = "ln.aspect";
export const DOC_FILE = "ln.txt";

export const ALL_FILES = [
  DOC_FILE,
  SERIES_FILE,
  DATA_FILE,
  ASPECT_FILE,
  ...MAPPING_FILES.map((m) => `ln.${m}`),
];

/** Human-friendly labels for dimension names, used in tool output and prompts. */
export const DIMENSION_LABELS: Record<string, string> = {
  absn: "absence",
  activity: "school enrollment / activity",
  ages: "age",
  born: "native / foreign born",
  cert: "certification / licensing",
  chld: "presence of children",
  class: "class of worker",
  disa: "disability",
  duration: "duration of unemployment",
  education: "educational attainment",
  entr: "new entrants / reentrants",
  expr: "experienced unemployed",
  hheader: "women who maintain families",
  hour: "hours worked",
  indy: "industry",
  jdes: "want a job",
  lfst: "labor force status",
  look: "job search",
  mari: "marital status",
  mjhs: "multiple jobholders",
  occupation: "occupation",
  orig: "Hispanic or Latino ethnicity",
  pcts: "percentage type",
  periodicity: "periodicity",
  race: "race",
  rjnw: "reason not at work",
  rnlf: "not in labor force: job search / reason",
  rwns: "part-time reason",
  seasonal: "seasonal adjustment",
  seek: "job seeker",
  sexs: "sex",
  tdat: "data type",
  tlwk: "telework",
  vets: "veteran status",
  wkst: "work status",
};
