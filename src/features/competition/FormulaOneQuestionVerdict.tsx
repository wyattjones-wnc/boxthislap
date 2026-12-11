import {
  questionDatasetKey,
  type FormulaOneQuestionDataset,
} from "./formulaOneQuestionDataset";
import { FormulaOneQuestionEvidence } from "./FormulaOneQuestionEvidence";
import { questionNeedsVerdict } from "./formulaOneReviewQueue";
import { FormulaOneVerdictChoice } from "./FormulaOneVerdictChoice";
import { suggestedVerdictAnswer } from "./formulaOneVerdictModel";
import {
  defaultQuestionVerdict,
  questionRuleDescription,
} from "../../../modules/formulaOneQuestionRules.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { FORMULA_ONE_ENDPOINT } from "../../../modules/siteConfig.js";
import {
  questionSource,
  scoreQuestionVerdict,
} from "../../../modules/formulaOneQuestions.js";
import type {
  FormulaOneQuestion,
  SeasonProgress,
} from "./FormulaOne2026QuestionsFeature";
import styles from "./FormulaOne2026QuestionsFeature.module.css";

export type { QuestionVerdict } from "../../../modules/formulaOneQuestions.js";
import type { QuestionVerdict } from "../../../modules/formulaOneQuestions.js";
export function FormulaOneQuestionVerdict({
  question,
  context = "main",
  close,
  next,
  season,
  loadingSeason = false,
}: {
  question: FormulaOneQuestion;
  context?: FormulaOneQuestionDataset;
  close: () => void;
  next?: () => void;
  season?: SeasonProgress;
  loadingSeason?: boolean;
}) {
  const client = useQueryClient();
  const suggestion = suggestedVerdictAnswer(question, season);
  const initialAnswer =
    question.verdict?.answer || question.answer || suggestion || "";
  const [editingAnswer, setEditingAnswer] = useState(!initialAnswer);
  const [answerChanged, setAnswerChanged] = useState(false);
  const [editingBet, setEditingBet] = useState<string | null>(null);
  const [editingScores, setEditingScores] = useState<string[]>([]);
  const [editingScoring, setEditingScoring] = useState(false);
  const [verdict, setVerdict] = useState<QuestionVerdict>(
    question.verdict ||
      ({
        ...defaultQuestionVerdict(question),
        answer: initialAnswer,
      } as QuestionVerdict),
  );
  useEffect(() => {
    if (!answerChanged && !question.verdict && !question.answer && suggestion) {
      setVerdict((previous) => ({ ...previous, answer: suggestion }));
      setEditingAnswer(false);
    }
  }, [suggestion, answerChanged, question.verdict, question.answer]);
  const patch = (value: Partial<QuestionVerdict>) =>
    setVerdict((previous) => ({ ...previous, ...value }));
  let preview: FormulaOneQuestion["bets"] = [];
  let previewError = "";
  try {
    preview = scoreQuestionVerdict(question, verdict).bets;
  } catch (error) {
    previewError = (error as Error).message;
  }
  const mutation = useMutation({
    mutationFn: async ({
      reopen,
      skip,
    }: {
      reopen: boolean;
      skip?: boolean;
      advance?: boolean;
    }) => {
      const token = await window.boxThisLapGetManagerAccessToken?.();
      if (!token) throw new Error("Sign in as an administrator to continue.");
      const response = await fetch(
        `${FORMULA_ONE_ENDPOINT.replace(/\/$/, "")}/api/admin/seasons/2026/questions/${question.number}/verdict${context === "main" ? "" : "?context=pretesting"}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            revision: question.revision || 0,
            source: questionSource(question),
            verdict,
            reopen,
            skip,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.ok)
        throw new Error(result.error || "The verdict could not be saved.");
    },
    onSuccess: async (_result, { advance, skip }) => {
      await client.invalidateQueries({
        queryKey: questionDatasetKey(context),
      });
      if (!skip)
        window.dispatchEvent(
          new CustomEvent("boxthislap:formula-one-question-verdict", {
            detail: { context },
          }),
        );
      if (advance && next) next();
      else close();
    },
  });
  const numberField = (
    label: string,
    key: "correct" | "incorrect" | "maximum" | "penalty" | "minimum",
  ) => (
    <FloatingField>
      <span>{label}</span>
      <input
        type="number"
        step="any"
        value={verdict[key] ?? ""}
        onChange={(event) => patch({ [key]: event.target.value })}
      />
    </FloatingField>
  );
  return (
    <ContainedDialog
      title={`Question ${question.number}: Final verdict`}
      close={() => {
        if (!mutation.isPending) close();
      }}
      footer={
        <>
          <button
            type="button"
            className="footer-copy-link"
            disabled={mutation.isPending}
            onClick={() => {
              if (
                question.skipReviewAvailable &&
                !question.skipped &&
                questionNeedsVerdict(question)
              ) {
                mutation.mutate({ reopen: false, skip: true, advance: true });
              } else if (next) next();
              else close();
            }}
          >
            Skip for now
          </button>
          {(question.verdict && !question.inheritedVerdict) ||
          question.verdictConflict ? (
            <button
              type="button"
              className="footer-copy-link"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ reopen: true })}
            >
              {context === "pretesting" && question.sharedVerdictAvailable
                ? "Use shared verdict"
                : "Reopen question"}
            </button>
          ) : null}
          <button
            type="button"
            className="action-button"
            disabled={mutation.isPending || Boolean(previewError)}
            onClick={() => mutation.mutate({ reopen: false })}
          >
            {mutation.isPending ? "Saving..." : "Save verdict"}
          </button>
          {next ? (
            <button
              type="button"
              className="action-button"
              disabled={mutation.isPending || Boolean(previewError)}
              onClick={() => mutation.mutate({ reopen: false, advance: true })}
            >
              Save and next
            </button>
          ) : null}
        </>
      }
    >
      <div className={styles.editor}>
        <h3>{question.question}</h3>
        <p>{questionRuleDescription(question)}</p>
        {question.inheritedVerdict ? (
          <p>
            Using the shared final answer. Scores use only Pretesting
            predictions.
          </p>
        ) : null}
        {question.scoringIssue ? (
          <p role="status">{question.scoringIssue}</p>
        ) : null}
        {question.verdictConflict ? (
          <p role="alert">
            The question or choices changed since the last verdict. Review every
            score before saving again.
          </p>
        ) : null}
        {verdict.mode === "manual" ? (
          <>
            <p>
              Enter a manager score for each prediction. Verdict notes are
              optional.
            </p>
            <FloatingField>
              <span>Verdict notes (optional)</span>
              <textarea
                value={verdict.answer}
                maxLength={4000}
                onChange={(event) => {
                  setAnswerChanged(true);
                  patch({ answer: event.target.value });
                }}
              />
            </FloatingField>
          </>
        ) : (
          <>
            <div className={styles.reviewValue}>
              <div>
                <strong>
                  {question.number === 14
                    ? "Actual points difference"
                    : "Answer"}
                </strong>
                <p className={styles.answerValue}>
                  {verdict.answer ||
                    (loadingSeason
                      ? "Loading approved results..."
                      : "Not determined")}
                </p>
                {!question.verdict && !question.answer && suggestion ? (
                  <small>From approved results</small>
                ) : null}
              </div>
              <button
                type="button"
                className="footer-copy-link"
                disabled={loadingSeason}
                onClick={() => setEditingAnswer(!editingAnswer)}
              >
                {editingAnswer ? "Done" : "Edit answer"}
              </button>
            </div>
            {editingAnswer && !loadingSeason ? (
              <FormulaOneVerdictChoice
                question={question}
                season={season}
                value={verdict.answer}
                label={
                  question.number === 14
                    ? "Actual points difference"
                    : "Final answer / verdict"
                }
                onChange={(answer) => {
                  setAnswerChanged(true);
                  patch({ answer });
                }}
              />
            ) : null}
            <FormulaOneQuestionEvidence
              question={question}
              season={season}
              loading={loadingSeason}
            />
          </>
        )}
        <button
          type="button"
          className="footer-copy-link"
          onClick={() => setEditingScoring(!editingScoring)}
        >
          {editingScoring ? "Done editing scoring" : "Edit scoring"}
        </button>
        {editingScoring ? (
          <>
            <FloatingField>
              <span>Scoring</span>
              <select
                value={verdict.mode}
                onChange={(event) =>
                  patch({ mode: event.target.value as QuestionVerdict["mode"] })
                }
              >
                <option value="manual">Points per manager</option>
                <option value="exact">Match final answer</option>
                <option value="numeric">Numeric difference</option>
                <option value="podium">Podium drivers (+10 / −5)</option>
                <option value="dnf">DNF races (10 per correct choice)</option>
                <option value="rounded">
                  Rounded difference (25 / 18 / 12)
                </option>
                <option value="race-points">Points at selected races</option>
                <option value="championship">Championship order</option>
              </select>
            </FloatingField>
            {verdict.mode === "exact" ? (
              <>
                {numberField("Correct points", "correct")}
                {numberField("Incorrect points", "incorrect")}
              </>
            ) : null}
            {verdict.mode === "numeric" ? (
              <>
                {numberField("Exact points", "maximum")}
                {numberField("Points lost per unit", "penalty")}
                {numberField("Minimum points (optional)", "minimum")}
              </>
            ) : null}
          </>
        ) : null}
        <h3>Score preview</h3>
        {!question.bets.some((bet) => bet.bet.trim()) ? (
          <p>No manager choices are recorded for this question.</p>
        ) : null}
        {question.bets.map((bet, index) => {
          const originalBet = bet.originalBet ?? bet.bet;
          const choice = verdict.betOverrides?.[bet.manager] ?? originalBet;
          return (
            <div
              className={styles.scoreRow}
              key={bet.manager}
              role="group"
              aria-label={`${bet.manager} prediction and score`}
            >
              <div className={styles.reviewValue}>
                <div>
                  <strong>{bet.manager}</strong>
                </div>
                {question.betEditingAvailable ? (
                  <button
                    type="button"
                    className="footer-copy-link"
                    aria-label={`Edit prediction for ${bet.manager}`}
                    onClick={() =>
                      setEditingBet(
                        editingBet === bet.manager ? null : bet.manager,
                      )
                    }
                  >
                    {editingBet === bet.manager ? "Done" : "Edit prediction"}
                  </button>
                ) : null}
              </div>
              <div>
                <span className={styles.valueLabel}>
                  {question.number === 14
                    ? "Predicted points difference"
                    : "Prediction"}
                </span>
                <p>{choice || "No choice"}</p>
                {choice !== originalBet ? (
                  <small>
                    Original prediction: {originalBet || "No choice"}
                  </small>
                ) : null}
              </div>
              {editingBet === bet.manager ? (
                <FormulaOneVerdictChoice
                  question={question}
                  season={season}
                  managerBet
                  value={choice}
                  label={`Prediction for ${bet.manager}`}
                  onChange={(value) => {
                    const betOverrides = {
                      ...verdict.betOverrides,
                      [bet.manager]: value,
                    };
                    if (value === originalBet) delete betOverrides[bet.manager];
                    const overrides = { ...verdict.overrides };
                    delete overrides[bet.manager];
                    patch({ betOverrides, overrides });
                  }}
                />
              ) : null}
              <div className={styles.reviewValue}>
                <div>
                  <span className={styles.valueLabel}>Manager score</span>
                  <strong>
                    {preview[index]?.points ??
                      (verdict.mode === "manual" &&
                      verdict.overrides[bet.manager] !== ""
                        ? verdict.overrides[bet.manager]
                        : undefined) ??
                      "—"}{" "}
                    pts
                  </strong>
                </div>
                {choice.trim() ? (
                  <button
                    type="button"
                    className="footer-copy-link"
                    aria-label={`Edit score for ${bet.manager}`}
                    onClick={() =>
                      setEditingScores((previous) =>
                        previous.includes(bet.manager)
                          ? previous.filter(
                              (manager) => manager !== bet.manager,
                            )
                          : [...previous, bet.manager],
                      )
                    }
                  >
                    Edit score
                  </button>
                ) : null}
              </div>
              {choice.trim() &&
              (editingScores.includes(bet.manager) ||
                verdict.mode === "manual") ? (
                <FloatingField>
                  <span>Manager score</span>
                  <input
                    type="number"
                    step="any"
                    aria-label={`Manager score for ${bet.manager}`}
                    value={verdict.overrides[bet.manager] ?? ""}
                    onChange={(event) =>
                      patch({
                        overrides: {
                          ...verdict.overrides,
                          [bet.manager]: event.target.value,
                        },
                      })
                    }
                  />
                </FloatingField>
              ) : null}
            </div>
          );
        })}
        {previewError ? <p role="status">{previewError}</p> : null}
        {mutation.isError ? (
          <>
            <p role="alert">{mutation.error.message}</p>
            <button
              type="button"
              className="footer-copy-link"
              onClick={async () => {
                await client.invalidateQueries({
                  queryKey: questionDatasetKey(context),
                });
                close();
              }}
            >
              Reload question
            </button>
          </>
        ) : null}
      </div>
    </ContainedDialog>
  );
}
