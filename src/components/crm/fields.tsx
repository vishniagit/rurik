"use client";

import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export function TextField({ name, label, error, className, multiline, ...props }: {
  name: string; label: string; error?: string; className?: string; multiline?: boolean;
} & Omit<React.ComponentProps<"input">, "name">) {
  const id = `f-${name}`;
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {multiline ? (
        <Textarea id={id} name={name} defaultValue={props.defaultValue as string} placeholder={props.placeholder} rows={4} aria-invalid={!!error} />
      ) : (
        <Input id={id} name={name} aria-invalid={!!error} {...props} />
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}

export function SelectField({ name, label, options, defaultValue, error, className, placeholder }: {
  name: string; label: string; options: { value: string; label: React.ReactNode }[]; defaultValue?: string; error?: string; className?: string; placeholder?: string;
}) {
  const id = `f-${name}`;
  return (
    <Field className={cn(className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select name={name} defaultValue={defaultValue}>
        <SelectTrigger id={id} className="w-full" aria-invalid={!!error}><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
