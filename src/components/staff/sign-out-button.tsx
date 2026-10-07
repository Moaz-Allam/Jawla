import type { AppLocale } from "@/i18n/routing";
import { signOut } from "@/lib/auth/actions";
import { type ButtonVariant, buttonClasses } from "@/components/ui/button";

/** Sign out form: ends the session and returns to the login page in the given language. */
export function SignOutButton({
  locale,
  label,
  variant = "secondary",
  className = "",
}: {
  locale: AppLocale;
  label: string;
  variant?: ButtonVariant;
  className?: string;
}) {
  return (
    <form action={signOut}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className={buttonClasses(variant, className)}>
        {label}
      </button>
    </form>
  );
}
