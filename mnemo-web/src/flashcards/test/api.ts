import { apiFetch, apiSend } from "@/api/client"
import type {
  RecordTestActivityDto,
  RecordTestAttemptDto,
  RetakeTestQueueDto,
  TestAttemptDto,
  TestQueueDto,
  TestResultDto,
  TestSummaryDto,
} from "@/api/types"
import { afterStudyWrite } from "@/flashcards/api"

function deckPath(deckId: string, suffix: string): string {
  return `/decks/${encodeURIComponent(deckId)}/${suffix}`
}

function post(body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}

export function fetchTestQueue(deckId: string): Promise<TestQueueDto> {
  return apiFetch<TestQueueDto>(deckPath(deckId, "test-queue"))
}

/** The server rebuilds the queue from the deck and drops suspended or deleted cards. */
export function fetchTestRetakeQueue(deckId: string, cardIds: string[]): Promise<TestQueueDto> {
  const body: RetakeTestQueueDto = { cardIds }
  return apiFetch<TestQueueDto>(deckPath(deckId, "test-queue/retake"), post(body))
}

export function recordAttempt(deckId: string, body: RecordTestAttemptDto): Promise<TestResultDto> {
  return afterStudyWrite(apiFetch<TestResultDto>(deckPath(deckId, "test-attempts"), post(body)))
}

/** Effort is recorded apart from the attempt. A test left halfway has no score. */
export function recordActivity(deckId: string, body: RecordTestActivityDto): Promise<void> {
  return afterStudyWrite(apiSend(deckPath(deckId, "test-activity"), post(body)))
}

/** An untested or missing deck answers hasAttempts false rather than an error. */
export function fetchTestSummary(deckId: string): Promise<TestSummaryDto> {
  return apiFetch<TestSummaryDto>(deckPath(deckId, "test-summary"))
}

export function fetchTestTrend(deckId: string, lastN: number): Promise<TestAttemptDto[]> {
  return apiFetch<TestAttemptDto[]>(`${deckPath(deckId, "test-trend")}?lastN=${lastN}`)
}
