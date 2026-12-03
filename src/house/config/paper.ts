/**
 * Paper-ticket animation parameters (PRD §7.2). Plain data, safe in the light shell.
 * Lengths in mm, speeds in mm/s, times in seconds.
 */

export type TicketEnd = 'tear' | 'stay' | 'flyAway'

export interface PaperParams {
  /** Strip width. 58 mm is the standard thermal roll. */
  paperWidth: number
  /** Fixed length, or 0 to fit the text. */
  paperLength: number
  /** Feed speed out of the slot. */
  feedSpeed: number
  /** Line-by-line feed like a thermal printer, instead of a smooth push. */
  stepped: boolean
  /** Pause between steps when `stepped`. */
  stepInterval: number
  /** Roll memory: how much the strip curls up towards its free end (0–1). */
  curl: number
  /** Resistance to bending under its own weight (0–1). */
  stiffness: number
  endMode: TicketEnd
  /** Ease to the back ¾ shot while printing, then back to where the camera was. */
  cameraFollow: boolean
  /** Printer hum: house shake amplitude while feeding (mm). */
  shakeAmount: number
  paperColor: string
  inkColor: string
  /** Text height (mm). */
  fontSize: number
  /** Paper speckle and ink unevenness (0–1). */
  grain: number
}

export const DEFAULT_PAPER: PaperParams = {
  paperWidth: 58,
  paperLength: 0,
  feedSpeed: 22,
  stepped: true,
  stepInterval: 0.09,
  curl: 0.35,
  stiffness: 0.45,
  endMode: 'tear',
  cameraFollow: true,
  shakeAmount: 0.35,
  paperColor: '#f7f4ec',
  inkColor: '#2b2a33',
  fontSize: 3.6,
  grain: 0.5,
}

export type PrintOptions = Partial<PaperParams>

/** A few messages for the GUI's "Random message" button. */
export const SAMPLE_MESSAGES = [
  'Bonjour Mamie !\nOn pense fort à toi.\nGros bisous de Lyon.',
  'Coucou ! Le jardin est magnifique ce matin, les tulipes sont sorties.',
  "Bon anniversaire !\nOn arrive samedi avec le gâteau. N'oublie pas les bougies.",
  'Il neige à Vaugneray ? Ici il pleut des cordes. Bisous mouillés.',
  'Photo du chat en pièce jointe (imagine-la). Il dort sur le radiateur depuis ce matin.',
  'Merci pour la confiture de coings, elle est déjà presque finie !',
]
