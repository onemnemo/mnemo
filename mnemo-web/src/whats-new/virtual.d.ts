declare module "virtual:changelog" {
  import type { ChangelogRelease } from "./changelog"

  const releases: ChangelogRelease[]
  export default releases
}
