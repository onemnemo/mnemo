import { ApiError, apiFetch, apiSend, apiToken } from "@/api/client"
import type { CardDto, GradeCardDto, StartStudySessionDto, StudySessionDto } from "@/api/types"
import { afterStudyWrite } from "@/flashcards/api"

// Each call returns the whole session state. These are plain functions.

const BASE = "/study/sessions"

function json(body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}

export function startSession(body: StartStudySessionDto): Promise<StudySessionDto> {
  return apiFetch<StudySessionDto>(BASE, json(body))
}

export function getSession(sessionId: string): Promise<StudySessionDto> {
  return apiFetch<StudySessionDto>(`${BASE}/${encodeURIComponent(sessionId)}`)
}

/** A 409 carries the live session state and it is returned. The request is hand-rolled because {@link apiFetch} drops error bodies. */
export function gradeCard(sessionId: string, body: GradeCardDto): Promise<StudySessionDto> {
  return afterStudyWrite(postGrade(sessionId, body))
}

async function postGrade(sessionId: string, body: GradeCardDto): Promise<StudySessionDto> {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "application/json" })
  const token = apiToken()
  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  const response = await fetch(`/api${BASE}/${encodeURIComponent(sessionId)}/grade`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  })

  if (response.ok || response.status === 409) {
    const data: unknown = await response.json()
    return data as StudySessionDto
  }

  throw new ApiError(response.statusText, response.status)
}

export function undoGrade(sessionId: string): Promise<StudySessionDto> {
  return afterStudyWrite(apiFetch<StudySessionDto>(`${BASE}/${encodeURIComponent(sessionId)}/undo`, { method: "POST" }))
}

export function dropCard(sessionId: string, cardId: string): Promise<StudySessionDto> {
  return afterStudyWrite(apiFetch<StudySessionDto>(`${BASE}/${encodeURIComponent(sessionId)}/drop`, json({ cardId })))
}

/** The server ends sessions idempotently so repeat calls are harmless. */
export function endSession(sessionId: string): Promise<void> {
  return afterStudyWrite(apiSend(`${BASE}/${encodeURIComponent(sessionId)}`, { method: "DELETE" }))
}

/** The session holds a copy from when its queue was built. This fetches the current text. */
export function fetchCard(cardId: string): Promise<CardDto> {
  return apiFetch<CardDto>(`/cards/${encodeURIComponent(cardId)}`)
}
