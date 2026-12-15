import { useState, type ReactNode, type RefObject } from "react"

import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"

import { questionIndex, QUESTIONS, type OnboardingStep } from "./steps"
import { AppearanceChoices } from "./steps/AppearanceStep"
import { Eyes } from "./steps/Eyes"
import { IdentityFields } from "./steps/IdentityStep"
import { LanguageMenu } from "./steps/LanguageMenu"

/**
 * Setup on a phone: a picture in the top half and a sheet below it with the question,
 * one main button and a text button under it.
 */
export function PhoneOnboarding({
  step,
  name,
  leaving,
  stepBox,
  onNameChange,
  onNext,
  onBack,
  onSkip,
  onStart,
}: {
  step: OnboardingStep
  name: string
  leaving: boolean
  stepBox: RefObject<HTMLDivElement | null>
  onNameChange: (next: string) => void
  onNext: () => void
  onBack: () => void
  onSkip: () => void
  onStart: () => void
}) {
  const t = useT()
  const { colour, pictureUrl } = useProfileIdentity()
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  const at = questionIndex(step)
  const trimmed = name.trim()

  const page: { title: string; lead?: string; art: ReactNode; body?: ReactNode; main: ReactNode; second?: ReactNode } =
    step === "welcome"
      ? {
          title: t("Onboarding", "WelcomeTitle"),
          lead: t("Onboarding", "WelcomeLead"),
          art: <Eyes mood="look" />,
          main: (
            <MainButton disabled={leaving} onClick={onNext}>
              {t("Onboarding", "WelcomeSetUp")}
            </MainButton>
          ),
          second: (
            <TextButton disabled={leaving} onClick={onSkip}>
              {t("Onboarding", "Skip")}
            </TextButton>
          ),
        }
      : step === "you"
        ? {
            // The desktop line speaks of "this machine", so the phone leaves it out.
            title: t("Onboarding", "NameTitle"),
            art: <ProfileMark name={name} colour={colour} pictureUrl={pictureUrl} size={112} />,
            body: <IdentityFields name={name} onNameChange={onNameChange} onSubmit={onNext} phone />,
            main: <MainButton onClick={onNext}>{t("Common", "Continue")}</MainButton>,
            second: <TextButton onClick={onBack}>{t("Common", "Back")}</TextButton>,
          }
        : step === "look"
          ? {
              title: t("Onboarding", "LookTitle"),
              lead: t("Onboarding", "LookBody"),
              art: <Eyes mood="rest" size={84} />,
              body: <AppearanceChoices />,
              main: <MainButton onClick={onNext}>{t("Common", "Continue")}</MainButton>,
              second: <TextButton onClick={onBack}>{t("Common", "Back")}</TextButton>,
            }
          : {
              title: trimmed ? t("Onboarding", "DoneTitleNamed", { 0: trimmed }) : t("Onboarding", "DoneTitle"),
              lead: t("Onboarding", "DoneBody"),
              art: <Eyes mood="rest" />,
              main: (
                <MainButton disabled={leaving} onClick={onStart}>
                  {t("Onboarding", "DoneStart")}
                </MainButton>
              ),
            }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative flex min-h-[180px] flex-1 items-center justify-center bg-[linear-gradient(to_bottom,var(--accent-wash),var(--canvas))] pt-[env(safe-area-inset-top)]">
        {at !== -1 && (
          <div
            role="progressbar"
            aria-label={t("Onboarding", "WelcomeSetUp")}
            aria-valuemin={1}
            aria-valuemax={QUESTIONS.length}
            aria-valuenow={at + 1}
            className="absolute top-[calc(env(safe-area-inset-top)+16px)] flex h-1 gap-1.5"
          >
            {QUESTIONS.map((question, index) => (
              <i key={question} className={cn("h-1 w-[34px] rounded-[2px] transition-colors duration-[var(--duration-panel)]", index <= at ? "bg-ink" : "bg-frame-active")} />
            ))}
          </div>
        )}
        {step === "welcome" && (
          <span className="absolute top-[calc(env(safe-area-inset-top)+8px)] right-3">
            <LanguageMenu container={portal} disabled={leaving} />
          </span>
        )}
        {/* Keyed on the step so each picture fades in. */}
        <div key={step} className="animate-[fade-in_var(--duration-normal)_var(--ease-out)]">
          {page.art}
        </div>
      </div>

      <div
        key={step}
        ref={stepBox}
        className="flex max-h-[72%] shrink-0 animate-[fade-in_var(--duration-fast)_var(--ease-out)] flex-col overflow-y-auto border-t border-line-soft bg-canvas px-6 pt-7 pb-[calc(max(16px,calc(env(safe-area-inset-bottom)-var(--keyboard-inset,0px)))+var(--keyboard-inset,0px))]"
      >
        <h1 tabIndex={-1} className="m-0 text-balance text-center text-[26px] font-[750] leading-[1.15] tracking-[-0.02em] text-ink outline-none">
          {page.title}
        </h1>
        {page.lead ? (
          <p className="mx-auto mt-2.5 mb-0 max-w-[320px] text-center text-[16px] leading-[1.4] text-ink-2">{page.lead}</p>
        ) : null}
        {page.body ? <div className="mt-6">{page.body}</div> : null}
        <div className="mt-7 flex flex-col items-stretch gap-1">
          {page.main}
          {page.second}
        </div>
      </div>
      <div ref={setPortal} />
    </div>
  )
}

function MainButton({ disabled, onClick, children }: { disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button size="lg" className="h-[52px] w-full rounded-full text-[17px]" disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  )
}

function TextButton({ disabled, onClick, children }: { disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" className="h-11 w-full rounded-full text-[16px] font-normal text-ink-2" disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  )
}
