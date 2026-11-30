import React from "react";
import { Platform, TextInput } from "react-native";
import { cn } from "@/lib/utils";

type InputProps = React.ComponentPropsWithoutRef<typeof TextInput> & {
  className?: string;
};

const Input = React.forwardRef<React.ElementRef<typeof TextInput>, InputProps>(
  ({ className, editable, ...props }, ref) => {
    return (
      <TextInput
        ref={ref}
        className={cn(
          "dark:bg-input border-input bg-background text-foreground flex w-full min-w-0 flex-row items-center rounded-md border px-3 py-2 text-base leading-5 shadow-sm shadow-black/5 sm:h-9",
          Platform.select({
            web: "w-full",
          }),
          editable === false &&
            cn(
              "opacity-50",
              Platform.select({
                web: "disabled:pointer-events-none disabled:cursor-not-allowed max-w-lg",
              }),
            ),
          Platform.select({
            web: cn(
              "placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground outline-none transition-[color,box-shadow] md:text-sm w-52",
              "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
              "aria-invalid:ring-destructive dark:aria-invalid:ring-destructive aria-invalid:border-destructive",
            ),
            native: "placeholder:text-muted-foreground",
          }),
          className,
        )}
        editable={editable}
        {...props}
      />
    );
  },
);

Input.displayName = "Input";

export { Input };
