export type DialogSize = "sm" | "md" | "lg" | "xl"

export const DIALOG_WIDTH: Record<DialogSize, number> = { sm: 440, md: 560, lg: 720, xl: 1020 }

const DIALOG_XL_HEIGHT = 660

export const DIALOG_XL_STYLE = {
  width: `min(${DIALOG_WIDTH.xl}px, calc(100vw - 32px))`,
  height: DIALOG_XL_HEIGHT,
  maxHeight: "calc(100vh - 48px)",
} as const

export const DIALOG_WIDTH_CLASS: Record<DialogSize, string> = {
  sm: "w-[440px] max-w-[calc(100vw-3rem)]",
  md: "w-[560px] max-w-[calc(100vw-3rem)]",
  lg: "w-[720px] max-w-[calc(100vw-3rem)]",
  xl: "w-[1020px] max-w-[calc(100vw-2rem)]",
}

export const DIALOG_XL_HEIGHT_CLASS = "h-[min(660px,calc(100vh-48px))]"

// A phone shows a dialog as a full-screen sheet that ends above the keyboard, as iOS and Android present a task.
export const PHONE_SHEET_CLASS = [
  "phone:fixed phone:inset-x-0 phone:top-0 phone:bottom-[var(--keyboard-inset,0px)] phone:h-auto phone:max-h-none phone:w-auto phone:max-w-none",
  "phone:translate-x-0 phone:translate-y-0 phone:rounded-none phone:border-0 phone:shadow-none phone:bg-canvas",
  "phone:pt-[env(safe-area-inset-top)] phone:pb-[max(0px,calc(env(safe-area-inset-bottom)-var(--keyboard-inset,0px)))]",
  "phone:animate-[phone-sheet-in_320ms_var(--ease-out)] phone:motion-reduce:animate-none",
].join(" ")
