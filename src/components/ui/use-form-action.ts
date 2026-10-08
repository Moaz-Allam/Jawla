"use client";

import { type FormEvent, startTransition, useActionState } from "react";
import { useHydrated } from "./use-hydrated";

/**
 * Runs a server action from a form's onSubmit instead of `<form action>`. React 19 resets every
 * uncontrolled field after a form action returns, even when it returns an error code, which would
 * wipe what the user typed. Submitting this way keeps their input on screen.
 */
export function useFormAction<State>(
  action: (previous: Awaited<State>, formData: FormData) => State | Promise<State>,
  initialState: Awaited<State>,
) {
  const [state, dispatch, pending] = useActionState<State, FormData>(action, initialState);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  }

  // `ready`: disable submit buttons until hydrated (see useHydrated).
  return { state, pending, onSubmit, ready: useHydrated() };
}
