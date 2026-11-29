import type { ReviewGrade } from "@/api/types"

/** Every screen draws the grades in this order. */
export const REVIEW_GRADES: readonly { grade: ReviewGrade; key: string }[] = [
  { grade: "again", key: "GradeAgain" },
  { grade: "hard", key: "GradeHard" },
  { grade: "good", key: "GradeGood" },
  { grade: "easy", key: "GradeEasy" },
]
