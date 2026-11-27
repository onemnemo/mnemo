import type { ReviewGrade } from "@/api/types"

/** The four answers in the order every screen draws them, with the translation key of each. */
export const REVIEW_GRADES: readonly { grade: ReviewGrade; key: string }[] = [
  { grade: "again", key: "GradeAgain" },
  { grade: "hard", key: "GradeHard" },
  { grade: "good", key: "GradeGood" },
  { grade: "easy", key: "GradeEasy" },
]
