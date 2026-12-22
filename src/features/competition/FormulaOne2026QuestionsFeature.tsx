import {
  buildFormulaOneRunningTotals,
  formatFormulaOneScore,
} from "./formulaOneRunningTotals";
import { FormulaOneQuestionDataDisclosure } from "./FormulaOneQuestionEvidence";
import { loadQuestionDataset } from "./formulaOneQuestionData";
import { FormulaOneDatasetSelect } from "./FormulaOneDatasetSelect";
import {
  questionDatasetKey,
  useQuestionDataset,
  type FormulaOneQuestionDataset,
} from "./formulaOneQuestionDataset";
import {
  questionReviewQueue,
  questionNeedsVerdict,
  type QuestionReviewMode,
} from "./formulaOneReviewQueue";
import { parseFormulaOneQuestions } from "../../../modules/formulaOneQuestions.js";
import {
  FormulaOneQuestionVerdict,
  type QuestionVerdict,
} from "./FormulaOneQuestionVerdict";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type CSSProperties } from "react";
import { useAppState } from "../../app/providers";
import {
  FORMULA_ONE_ENDPOINT,
  MANAGER_COLORS,
} from "../../../modules/siteConfig.js";
import { getFormulaOneQuestionProgress } from "../../../modules/formulaOneProgress.js";
import { formatFormulaOneQuestionOption } from "../../../modules/formulaOnePublic.js";
import styles from "./FormulaOne2026QuestionsFeature.module.css";

export interface FormulaOneBet {
  manager: string;
  bet: string;
  originalBet?: string;
  points: number | string;
}
export interface FormulaOneQuestion {
  id: string;
  number: number;
  question: string;
  answer: string;
  bets: FormulaOneBet[];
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
export interface ProgressSection {
  label: string;
  entries: Array<[string, number | string]>;
  unit?: string;
}
export interface QuestionProgress extends ProgressSection {
  sections?: ProgressSection[];
  details?: string[];
  betProgress?: Record<string, string>;
}
export interface SeasonProgress {
  counts: Record<string, Record<string, number>>;
  drivers: Array<Record<string, unknown>>;
  constructors: Array<Record<string, unknown>>;
  rounds: Array<Record<string, unknown>>;
  teammatePairs: Array<Record<string, unknown>>;
  completedRounds: number;
}

export function parseFormulaOne2026Questions(
  csv: string,
): FormulaOneQuestion[] {
  return parseFormulaOneQuestions(csv, 2026);
}

async function loadProgress(signal: AbortSignal): Promise<SeasonProgress> {
  const response = await fetch(
    `${FORMULA_ONE_ENDPOINT.replace(/\/$/, "")}/api/seasons/2026/questions/progress`,
    { signal },
  );
  if (!response.ok) throw new Error("Provisional results are unavailable.");
  const data = await response.json();
  if (!data.ok || !Array.isArray(data.drivers) || !Array.isArray(data.rounds))
    throw new Error("Provisional results are unavailable.");
  return data;
}

export function getQuestionProgress(
  question: FormulaOneQuestion,
  season?: SeasonProgress,
) {
  return !question.answer && season
    ? (getFormulaOneQuestionProgress(
        question,
        season,
      ) as QuestionProgress | null)
    : null;
}

function ProgressEntries({
  entries,
  unit,
}: Pick<ProgressSection, "entries" | "unit">) {
  return entries.length ? (
    <ul>
      {entries.map(([name, value], index) => (
        <li key={`${name}:${index}`}>
          {name}:{" "}
          <strong>
            {value}
            {unit ? ` ${unit}` : ""}
          </strong>
        </li>
      ))}
    </ul>
  ) : null;
}
function ProvisionalResult({ progress }: { progress: QuestionProgress }) {
  return (
    <div className={styles.progress}>
      <p>
        <strong>In Progress</strong> · {progress.label}
      </p>
      <ProgressEntries entries={progress.entries} unit={progress.unit} />
      {progress.sections?.map((section) => (
        <div key={section.label}>
          <p>
            <strong>{section.label}</strong>
          </p>
          <ProgressEntries entries={section.entries} unit={section.unit} />
        </div>
      ))}
      {progress.details?.length ? (
        <ul>
          {progress.details.map((detail, index) => (
            <li key={index}>{detail}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
function ManagerChip({ name }: { name: string }) {
  const displayName = name.trim().split(/\s+/)[0] || "Manager";
  const color =
    MANAGER_COLORS[displayName.toLowerCase() as keyof typeof MANAGER_COLORS] ||
    "#5f6978";
  return (
    <span
      className="manager-chip"
      style={{ "--manager-color": color } as CSSProperties}
    >
      <span aria-hidden="true" className="manager-dot" />
      <span className="manager-name">{displayName}</span>
    </span>
  );
}

export function FormulaOne2026QuestionsPage() {
  const context = useQuestionDataset();
  return <FormulaOneQuestionsForDataset key={context} context={context} />;
}
function FormulaOneQuestionsForDataset({
  context,
}: {
  context: FormulaOneQuestionDataset;
}) {
  const { route, session } = useAppState();
  const client = useQueryClient();
  const [reviewMode, setReviewMode] = useState<QuestionReviewMode>("pending");
  const [selection, setSelection] = useState(
    context === "pretesting" ? "" : "in-progress",
  );
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const enabled = route === "formula-1-2026-questions";
  const questions = useQuery({
    queryKey: questionDatasetKey(context),
    queryFn: ({ signal }) => loadQuestionDataset(signal, context),
    enabled,
  });
  const season = useQuery({
    queryKey: ["formula-one", 2026, "question-progress"],
    queryFn: ({ signal }) => loadProgress(signal),
    enabled,
    staleTime: 60_000,
  });
  const isAdmin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const runningTotals = useMemo(
    () => buildFormulaOneRunningTotals(questions.data || []),
    [questions.data],
  );
  const canJudge =
    isAdmin &&
    Boolean(
      questions.data?.some((question) => question.revision !== undefined),
    );
  const pendingQueue = questionReviewQueue(questions.data || [], "pending");
  const skippedQueue = questionReviewQueue(questions.data || [], "skipped");
  const canReviewSkipped = Boolean(
    questions.data?.some((question) => question.skipReviewAvailable),
  );
  const startReview = (mode: QuestionReviewMode) => {
    setReviewMode(mode);
    setSelection(mode === "skipped" ? "skipped" : "");
    setSearch("");
    setEditing(questionReviewQueue(questions.data || [], mode)[0]?.id || null);
  };
  const advanceReview = (number: number) => {
    const latest =
      client.getQueryData<FormulaOneQuestion[]>(questionDatasetKey(context)) ||
      questions.data ||
      [];
    setEditing(
      questionReviewQueue(latest, reviewMode).find(
        (question) => question.number > number,
      )?.id || null,
    );
  };
  const filtered = (questions.data || []).filter((question) => {
    if (
      selection === "in-progress" &&
      (!question.bets.some((bet) => bet.bet.trim()) ||
        !getQuestionProgress(question, season.data))
    )
      return false;
    if (
      selection === "skipped" &&
      (!question.skipped || !questionNeedsVerdict(question))
    )
      return false;
    if (selection === "final" && !question.verdict && !question.answer)
      return false;
    if (
      selection &&
      selection !== "in-progress" &&
      selection !== "final" &&
      selection !== "skipped" &&
      selection !== question.id
    )
      return false;
    return question.question
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  });
  const message =
    selection === "skipped" && !questions.isPending && !questions.isError
      ? "No skipped questions."
      : questions.isPending
        ? "Loading Formula 1 questions..."
        : questions.isError
          ? "Formula 1 questions are unavailable."
          : selection === "in-progress" && season.isPending
            ? "Loading provisional Formula 1 data..."
            : selection === "in-progress" && season.isError
              ? "Provisional results are unavailable. Select All questions to view bets."
              : selection === "in-progress" && !search.trim()
                ? "No questions have provisional data yet. Select All questions to view bets."
                : "No Formula 1 questions match that filter.";
  return (
    <>
      <div className={`league-detail-heading ${styles.heading}`}>
        <div>
          <h2>Formula 1</h2>
          <p>2026 Questions</p>
        </div>
        {isAdmin ? (
          <div className={styles.reviewActions}>
            {canJudge ? (
              <>
                <button
                  className="action-button"
                  disabled={!pendingQueue.length}
                  onClick={() => startReview("pending")}
                >
                  Review answers
                </button>
                {canReviewSkipped ? (
                  <button
                    className={`action-button ${styles.secondaryAction}`}
                    disabled={!skippedQueue.length}
                    onClick={() => startReview("skipped")}
                  >
                    Review Skipped
                  </button>
                ) : null}
              </>
            ) : null}
            <a
              className={`action-button ${styles.secondaryAction}`}
              href="#formula-1-2026-manage"
              data-page-link="formula-1-2026-manage"
            >
              Manage
            </a>
          </div>
        ) : null}
      </div>
      <div className={`formula-one-controls ${styles.datasetControls}`}>
        <FormulaOneDatasetSelect />
        <FloatingField className="select-control">
          <span>Question</span>
          <select
            id="formula-one-2026-question-select"
            value={selection}
            onChange={(event) => {
              setSelection(event.target.value);
              setSearch("");
            }}
          >
            <option value="in-progress">In Progress</option>
            <option value="">All questions</option>
            <option value="final">Final answers</option>
            {canJudge && canReviewSkipped ? (
              <option value="skipped">Skipped questions</option>
            ) : null}
            {questions.data?.map((question) => (
              <option
                key={question.id}
                value={question.id}
                title={question.question}
              >
                {formatFormulaOneQuestionOption(question)}
              </option>
            ))}
          </select>
        </FloatingField>
        <FloatingField className="filter-control">
          <span>Filter</span>
          <input
            id="formula-one-2026-question-filter"
            type="search"
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </FloatingField>
      </div>
      <div className={styles.list} id="formula-one-2026-question-list">
        {!filtered.length ? (
          <article className={styles.card}>
            <p className={styles.message}>{message}</p>
            {questions.isError ||
            (selection === "in-progress" && season.isError) ? (
              <button
                className="action-button"
                onClick={() => {
                  if (questions.isError) void questions.refetch();
                  if (season.isError) void season.refetch();
                }}
              >
                Retry
              </button>
            ) : null}
          </article>
        ) : (
          filtered.map((question) => {
            const progress = getQuestionProgress(question, season.data);
            return (
              <article className={styles.card} key={question.id}>
                <header>
                  <span className={styles.number}>
                    Question {question.number}
                  </span>
                  <h3>{question.question}</h3>
                  {question.verdict ? <p>Final</p> : null}
                  {question.verdictConflict ? (
                    <p role="alert">
                      Choices changed. This verdict needs review.
                    </p>
                  ) : null}
                  {canJudge ? (
                    <button
                      className="footer-copy-link"
                      onClick={() => {
                        setReviewMode(
                          selection === "skipped" ? "skipped" : "pending",
                        );
                        setEditing(question.id);
                      }}
                    >
                      {question.verdict ? "Edit verdict" : "Final verdict"}
                    </button>
                  ) : null}
                  {question.answer &&
                  (question.verdict ||
                    !question.question
                      .toLowerCase()
                      .includes("bold prediction")) ? (
                    <p>
                      {question.number === 14
                        ? "Actual points difference"
                        : "Answer"}
                      : <strong>{question.answer}</strong>
                    </p>
                  ) : null}
                  {question.scoringIssue ? (
                    <p role="status">{question.scoringIssue}</p>
                  ) : null}
                  {progress ? <ProvisionalResult progress={progress} /> : null}
                </header>
                <FormulaOneQuestionDataDisclosure
                  question={question}
                  season={season.data}
                  loading={season.isPending}
                  error={season.isError}
                  onRetry={() => {
                    void season.refetch();
                  }}
                />
                <div>
                  {question.bets.map((bet, index) => (
                    <div
                      className={`${styles.bet} ${isAdmin ? styles.betWithTotal : ""}`}
                      key={`${bet.manager}:${index}`}
                    >
                      <div>
                        <ManagerChip name={bet.manager} />
                        <span className={styles.valueLabel}>
                          {question.number === 14
                            ? "Predicted points difference"
                            : "Prediction"}
                        </span>
                        <p>{bet.bet || "No bet listed"}</p>
                        {progress?.betProgress?.[bet.bet] ? (
                          <p>{progress.betProgress[bet.bet]}</p>
                        ) : null}
                      </div>
                      <div className={styles.managerScore}>
                        <span className={styles.valueLabel}>Manager score</span>
                        <strong>{formatFormulaOneScore(bet.points)}</strong>
                        {isAdmin ? (
                          <div className={styles.runningTotal}>
                            <span className={styles.valueLabel}>
                              Running total
                            </span>
                            <strong
                              title={`Through Question ${question.number}`}
                            >
                              {formatFormulaOneScore(
                                runningTotals
                                  .get(question.number)
                                  ?.get(bet.manager) ?? 0,
                              )}
                            </strong>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            );
          })
        )}
      </div>
      {canJudge &&
      editing &&
      questions.data?.some((question) => question.id === editing)
        ? (() => {
            const index = questions.data.findIndex(
              (question) => question.id === editing,
            );
            return (
              <FormulaOneQuestionVerdict
                key={editing}
                question={questions.data[index]}
                context={context}
                season={season.data}
                loadingSeason={season.isPending}
                close={() => setEditing(null)}
                next={
                  questionReviewQueue(questions.data, reviewMode).some(
                    (question) =>
                      question.number > questions.data[index].number,
                  )
                    ? () => advanceReview(questions.data[index].number)
                    : undefined
                }
              />
            );
          })()
        : null}
    </>
  );
}
