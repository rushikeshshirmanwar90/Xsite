import { Ionicons } from '@expo/vector-icons'

type IoniconName = keyof typeof Ionicons.glyphMap

/**
 * An icon and a colour for each shop category, so a long list of materials can
 * be scanned by shape and colour before reading. Colours are mid-tone, used as
 * icon colour on a ~12% tint of themselves, which reads in light and dark mode.
 */
export interface CategoryStyle {
  icon: IoniconName
  color: string
  /** the colour at ~12% opacity, for the tile behind the icon */
  tint: string
}

const style = (icon: IoniconName, color: string): CategoryStyle => ({ icon, color, tint: `${color}1F` })

const STYLES: Record<string, CategoryStyle> = {
  Cement: style('cube-outline', '#64748B'),
  Aggregates: style('layers-outline', '#A16207'),
  'Bricks & Blocks': style('grid-outline', '#C2410C'),
  Steel: style('barbell-outline', '#2563EB'),
  Chemicals: style('flask-outline', '#7C3AED'),
  'Wood & Plywood': style('albums-outline', '#92400E'),
  Plumbing: style('water-outline', '#0891B2'),
  Electrical: style('flash-outline', '#CA8A04'),
  'Tiles & Stone': style('apps-outline', '#0D9488'),
  Paints: style('color-palette-outline', '#DB2777'),
  Hardware: style('construct-outline', '#475569'),
  Roofing: style('home-outline', '#B91C1C'),
  'Glass & Aluminium': style('browsers-outline', '#0284C7'),
  'Tools & Safety': style('shield-checkmark-outline', '#16A34A'),
}

const FALLBACK = style('pricetag-outline', '#2563EB')

export const categoryStyle = (category?: string | null): CategoryStyle => (category && STYLES[category]) || FALLBACK
