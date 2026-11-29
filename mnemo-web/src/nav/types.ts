// Mirrors Mnemo.Host/Contracts/NavDto.

export interface NavItemModel {
  route: string
  labelKey: string
  namespace: string
  icon: string
  order: number
  childRoutes: string[]
}

export interface NavCategoryModel {
  key: string
  namespace: string
  order: number
  footer: boolean
  items: NavItemModel[]
}
