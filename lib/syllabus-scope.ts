// /lib/syllabus-scope.ts — Hard syllabus boundary (zero tokens)
// A question is in scope only if it names something from the selected year's syllabus.
// Pure module: callers pass in the topics.

export interface ScopeTopic {
  topic:          string;
  topic_slug:     string;
  subject_label?: string | null;
  keywords?:      string[] | null;
}

// Other common ways students write a syllabus item
const ALIASES: Record<string, string[]> = {
  pointers_and_arrays:          ['#include', 'printf', 'scanf', 'int main', 'malloc', 'segmentation fault', 'c program'],
  karnaugh_map:                 ['karnaugh', 'kmap'],
  sequential_logic_flip_flops:  ['flipflop'],
  op_amp_fundamentals:          ['opamp', 'operational amplifier'],
  verilog_basics:               ['endmodule'],
  maxwells_equations:           ['maxwell'],
  ohms_law_kirchhoffs_laws:     ['ohm', 'electric current'],
};

// Everyday English words: one alone is not enough, two different ones are
const GENERIC = new Set([
  'advertising', 'array', 'bandwidth', 'blocking', 'broker', 'carrier', 'clock', 'cluster',
  'coefficient', 'contribution', 'conversion', 'counter', 'current', 'curl', 'deviation',
  'divergence', 'efficiency', 'feedback', 'frame', 'frequency', 'gain', 'grouping', 'latch',
  'linearity', 'module', 'network', 'novelty', 'parallel', 'patent', 'pole', 'port',
  'reconstruction', 'reduction', 'reg', 'regulation', 'resistance', 'resolution', 'ripple',
  'scaling', 'sequential', 'series', 'shifting', 'signal', 'stability', 'synthesis', 'timer',
  'topic', 'wire', 'zero',
]);

// Too common to count at all
const IGNORED = new Set(['and', 'or', 'not', 't', 'd']);

// Acronyms that are also English words: matched only when typed in capitals
const CAPS_ONLY = new Set(['AP', 'ARM', 'ASK', 'IP', 'POS', 'STA']);

const TITLE_SUFFIX = /\s+(fundamentals|basics|simplification|analysis|configuration|overview|characteristics|techniques?|theory|algorithms)$/;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim();
}

function contains(haystack: string, term: string): boolean {
  return new RegExp(`(^| )${term}(s|es)?( |$)`).test(haystack);
}

function termsFor(t: ScopeTopic): string[] {
  const titleParts = t.topic.split(/\s+(?:—|–|-|and)\s+|[—–/,]/).map(normalize);
  return [
    normalize(t.topic),
    ...titleParts,
    ...titleParts.map(p => p.replace(TITLE_SUFFIX, '')),
    normalize(t.subject_label ?? ''),
    ...(t.keywords ?? []).filter(k => !CAPS_ONLY.has(k)).map(normalize),
    ...(ALIASES[t.topic_slug] ?? []).map(normalize),
  ];
}

export function isInSyllabus(query: string, topics: ScopeTopic[]): boolean {
  const text        = normalize(query);
  const mixedCase   = /[a-z]/.test(query);
  const genericHits = new Set<string>();

  for (const t of topics) {
    const acronyms = (t.keywords ?? []).filter(k => CAPS_ONLY.has(k));
    if (mixedCase && acronyms.some(a => new RegExp(`\\b${a}\\b`).test(query))) return true;

    for (const term of termsFor(t)) {
      if (term.length < 2 || IGNORED.has(term) || !contains(text, term)) continue;
      if (CAPS_ONLY.has(term.toUpperCase())) {
        if (mixedCase && new RegExp(`\\b${term.toUpperCase()}\\b`).test(query)) return true;
        continue;
      }
      const singular = term.replace(/s$/, '');
      const generic  = GENERIC.has(term) ? term : GENERIC.has(singular) ? singular : null;
      if (!generic) return true;
      genericHits.add(generic);
    }
  }
  return genericHits.size >= 2;
}

function subjectList(topics: ScopeTopic[]): string {
  return Array.from(new Set(topics.map(t => t.subject_label).filter(Boolean))).join(', ');
}

export function outOfScopeMessage(year: number, topics: ScopeTopic[]): string {
  return `Sorry, I can only help with topics from the Year ${year} ECE syllabus, so I can't answer this one. ` +
    `Your Year ${year} subjects are: ${subjectList(topics)}.\n\n` +
    `Please ask again and name the topic or concept you are working on.`;
}

// Second line of defence for questions that mention a syllabus term but ask about something else
export function scopeInstruction(year: number, topics: ScopeTopic[]): string {
  return `\n\nSTRICT SCOPE (overrides everything else): answer only about these Year ${year} syllabus topics: ` +
    `${topics.map(t => t.topic).join('; ')}. ` +
    `If the request, or any part of it, is about something else (for example sports, politics or movies), ` +
    `do not answer that part; say politely that it is outside the Year ${year} syllabus.`;
}
