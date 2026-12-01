"use client";

import { defineStoryFactory } from "@fumadocs/story/next/client";
import { TabButton, Toggles } from "@bedform/ui/toggles";
import { useEffect, useRef, useState } from "react";

interface TogglesPreviewProps {
  disabledOption: boolean;
  initialValue: string;
}

const options = ["Day", "Night", "Always"];

function TogglesPreview({ disabledOption, initialValue }: TogglesPreviewProps) {
  const [mounted, setMounted] = useState(false);
  const [value, setValue] = useState(initialValue);
  const togglesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Clicks and the arrow, Home and End keys select a tab, which dispatches a
  // native change event; React's onChange does not fire for buttons.
  useEffect(() => {
    const toggles = togglesRef.current;
    const listener = (event: Event) => {
      setValue((event.target as HTMLButtonElement).value);
    };

    toggles?.addEventListener("change", listener);
    return () => toggles?.removeEventListener("change", listener);
  }, [mounted]);

  if (!mounted) {
    return null;
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <Toggles aria-label="Daylight cycle" ref={togglesRef}>
        {options.map((option) => {
          const optionValue = option.toLowerCase();
          return (
            <TabButton
              key={optionValue}
              disabled={disabledOption && optionValue === "always"}
              selected={value === optionValue}
              type="button"
              value={optionValue}
            >
              {option}
            </TabButton>
          );
        })}
      </Toggles>
      <output aria-live="polite">Selected: {value}</output>
    </div>
  );
}

const { defineStory } = defineStoryFactory();

export const togglesStory = defineStory({
  Component: TogglesPreview,
  displayName: "Toggles",
  args: {
    initial: {
      disabledOption: false,
      initialValue: "day",
    },
  },
});

export const TogglesStory = togglesStory.WithControl;
