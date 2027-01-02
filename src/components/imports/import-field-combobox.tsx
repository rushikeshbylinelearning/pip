"use client";

import {
  CREATE_FIELD_VALUE,
  fieldDescription,
  fieldLabel,
  type CustomFieldOption,
  type MappingOptionGroup,
} from "@/components/imports/import-map-options";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MAPPING_EXTRA, MAPPING_IGNORE, type MappingChoice } from "@/modules/prospects/import";
import { cn } from "@/lib/utils";
import { Check, ChevronsUpDown } from "lucide-react";
import { useMemo, useState } from "react";

export function ImportFieldCombobox({
  id,
  value,
  groups,
  customFields,
  usedBy,
  suggestions,
  onChange,
  onCreateField,
}: {
  id: string;
  value: MappingChoice;
  groups: MappingOptionGroup[];
  customFields: CustomFieldOption[];
  usedBy: Record<string, string>;
  suggestions: MappingChoice[];
  onChange: (value: MappingChoice) => void;
  onCreateField: () => void;
}) {
  const [open, setOpen] = useState(false);
  const label = fieldLabel(value, customFields);

  const suggestionOptions = useMemo(() => {
    const seen = new Set<string>();
    return suggestions
      .filter((choice) => {
        if (seen.has(choice)) return false;
        seen.add(choice);
        return true;
      })
      .map((choice) => ({
        value: choice,
        label: fieldLabel(choice, customFields),
        description: fieldDescription(choice),
      }));
  }, [customFields, suggestions]);

  function choose(next: string) {
    if (next === CREATE_FIELD_VALUE) {
      setOpen(false);
      onCreateField();
      return;
    }
    onChange(next as MappingChoice);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={`Save as ${label}`}
          className="h-auto min-h-9 w-full justify-between px-3 py-2 text-left font-normal"
        >
          <span className="truncate">{label}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(100vw-2rem,22rem)] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search fields…" />
          <CommandList>
            <CommandEmpty>No matching field.</CommandEmpty>
            {suggestionOptions.length ? (
              <CommandGroup heading="Suggestions">
                {suggestionOptions.map((option) => (
                  <FieldItem
                    key={`sug-${option.value}`}
                    option={option}
                    selected={value === option.value}
                    usedBy={usedBy[option.value]}
                    onChoose={choose}
                  />
                ))}
              </CommandGroup>
            ) : null}
            {groups.map((group) =>
              group.options.length ? (
                <CommandGroup key={group.label} heading={group.label}>
                  {group.options.map((option) => (
                    <FieldItem
                      key={option.value}
                      option={option}
                      selected={value === option.value}
                      usedBy={
                        option.value === MAPPING_EXTRA || option.value === MAPPING_IGNORE
                          ? undefined
                          : usedBy[option.value]
                      }
                      onChoose={choose}
                    />
                  ))}
                </CommandGroup>
              ) : null,
            )}
            <CommandSeparator />
            <CommandGroup>
              <CommandItem value="Create a new field" onSelect={() => choose(CREATE_FIELD_VALUE)}>
                Create a new field
              </CommandItem>
              <CommandItem
                value="Keep as extra information"
                onSelect={() => choose(MAPPING_EXTRA)}
              >
                Keep as extra information
              </CommandItem>
              <CommandItem value="Do not import" onSelect={() => choose(MAPPING_IGNORE)}>
                Don&apos;t import
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function FieldItem({
  option,
  selected,
  usedBy,
  onChoose,
}: {
  option: { value: string; label: string; description: string };
  selected: boolean;
  usedBy?: string;
  onChoose: (value: string) => void;
}) {
  return (
    <CommandItem value={`${option.label} ${option.description}`} onSelect={() => onChoose(option.value)}>
      <Check className={cn("size-4", selected ? "opacity-100" : "opacity-0")} />
      <span className="flex min-w-0 flex-col">
        <span>{option.label}</span>
        <span className="text-xs text-muted-foreground">
          {option.description}
          {usedBy ? ` · already used by ${usedBy}` : ""}
        </span>
      </span>
    </CommandItem>
  );
}
