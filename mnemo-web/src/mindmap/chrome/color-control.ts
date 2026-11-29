export interface ColorControl {
  slot: number | null
  color: string | undefined
  inherited: boolean
  inheritedColor: string | undefined
  hasSubtree: boolean
  below: number
  branching: boolean
  onPick: (token: string | null, subtree: boolean) => void
}
