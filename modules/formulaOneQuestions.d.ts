export interface QuestionBet {
  manager: string;
  bet: string;
  originalBet?: string;
  points: number | string;
}
export interface QuestionVerdict {
  mode:
    | "exact"
    | "numeric"
    | "manual"
    | "podium"
    | "dnf"
    | "rounded"
    | "race-points"
    | "championship";
  answer: string;
  correct?: number | string;
  incorrect?: number | string;
  maximum?: number | string;
  penalty?: number | string;
  minimum?: number | string | null;
  overrides: Record<string, number | string>;
  betOverrides?: Record<string, string>;
}
export interface Question {
  id: string;
  number: number;
  question: string;
  answer: string;
  bets: QuestionBet[];
  revision?: number;
  verdict?: QuestionVerdict | null;
  verdictConflict?: boolean;
  betEditingAvailable?: boolean;
  skipReviewAvailable?: boolean;
  skipped?: boolean;
  inheritedVerdict?: boolean;
  sharedVerdictAvailable?: boolean;
  scoringIssue?: string;
}
export interface VerdictRecord {
  question_number: number;
  revision: number;
  source_json: string;
  verdict_json: string | null;
}
export function parseFormulaOneQuestions(
  csv: string,
  year?: number,
): Question[];
export function questionSource(question: Question): string;
export function scoreQuestionVerdict(
  question: Question,
  input: QuestionVerdict,
): { verdict: QuestionVerdict; bets: QuestionBet[] };
export function buildQuestionResults(
  questions: Question[],
  records: VerdictRecord[],
): {
  questions: Question[];
  standings: Array<{
    manager: string;
    points: number;
    questions: number;
    scored: number;
    rank: number;
  }>;
};
