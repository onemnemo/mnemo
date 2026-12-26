import { apiFetch, apiFetchExpecting, apiSend, jsonBody } from "@/api/client"
import type { CardDto, GradeCardDto, StartStudySessionDto, StudySessionDto } from "@/api/types"
import { afterStudyWrite } from "@/flashcards/api"

// Each call returns the whole session state. These are plain functions.

const BASE = "/study/sessions"

export function startSession(body: StartStudySessionDto): Promise<StudySessionDto> {
  return apiFetch<StudySessionDto>(BASE, jsonBody(body))
}

export function getSession(sessionId: string): Promise<StudySessionDto> {
  return apiFetch<StudySessionDto>(`${BASE}/${encodeURIComponent(sessionId)}`)
}

// A lost reply can leave the host one turn ahead. Its 409 carries the resulting state.
function postTurn(sessionId: string, action: "grade" | "undo", body: { revision: number }): Promise<StudySessionDto> {
  const url = `${BASE}/${encodeURIComponent(sessionId)}/${action}`
  return afterStudyWrite(apiFetchExpecting<StudySessionDto>(url, [409], jsonBody(body)).then(({ data }) => data))
}

export function gradeCard(sessionId: string, body: GradeCardDto): Promise<StudySessionDto> {
  return postTurn(sessionId, "grade", body)
}

export function undoGrade(sessionId: string, revision: number): Promise<StudySessionDto> {
  return postTurn(sessionId, "undo", { revision })
}

export function dropCard(sessionId: string, cardId: string): Promise<StudySessionDto> {
  return afterStudyWrite(apiFetch<StudySessionDto>(`${BASE}/${encodeURIComponent(sessionId)}/drop`, jsonBody({ cardId })))
}

/** The server ends sessions idempotently so repeat calls are harmless. */
export function endSession(sessionId: string): Promise<void> {
  return afterStudyWrite(apiSend(`${BASE}/${encodeURIComponent(sessionId)}`, { method: "DELETE" }))
}

/** The session holds a copy from when its queue was built. This fetches the current text. */
export function fetchCard(cardId: string): Promise<CardDto> {
  return apiFetch<CardDto>(`/cards/${encodeURIComponent(cardId)}`)
}
