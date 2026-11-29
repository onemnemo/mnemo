// When min is above max the result is max. .NET Math.Clamp throws instead.
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
