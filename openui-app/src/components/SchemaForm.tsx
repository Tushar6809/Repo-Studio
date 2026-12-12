"use client";

import type { McpToolInfo, McpToolSchemaProperty } from "@/lib/mcp";
import { useState } from "react";

interface SchemaFormProps {
  tool: McpToolInfo;
  values: Record<string, unknown>;
  onChange: (nextValues: Record<string, unknown>) => void;
  disabled?: boolean;
}

function resolveType(prop: McpToolSchemaProperty): string {
  if (Array.isArray(prop.type)) {
    return prop.type.find((t) => t !== "null") ?? prop.type[0] ?? "string";
  }
  return prop.type ?? "string";
}

function isFileHint(name: string, prop: McpToolSchemaProperty): boolean {
  const hay = `${name} ${prop.description ?? ""} ${prop.format ?? ""}`.toLowerCase();
  return /\b(file|filepath|filename|path|directory|folder|upload|binary)\b/.test(hay);
}

function isLongTextHint(name: string, prop: McpToolSchemaProperty): boolean {
  const hay = `${name} ${prop.description ?? ""}`.toLowerCase();
  return /\b(body|content|description|markdown|code|query|sql|prompt|message|text|patch|diff|notes|summary)\b/.test(
    hay,
  );
}

export function buildInitialFormValues(tool: McpToolInfo): Record<string, unknown> {
  const props = tool.inputSchema?.properties ?? {};
  const initial: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(props)) {
    if (prop.default !== undefined) {
      initial[key] = prop.default;
      continue;
    }
    const t = resolveType(prop);
    if (t === "boolean") {
      initial[key] = false;
    } else if (prop.enum && prop.enum.length > 0) {
      initial[key] = prop.enum[0];
    } else if (t === "array") {
      initial[key] = [];
    } else if (t === "object") {
      initial[key] = {};
    } else {
      initial[key] = "";
    }
  }
  return initial;
}

export function SchemaForm({ tool, values, onChange, disabled }: SchemaFormProps) {
  const properties = tool.inputSchema?.properties ?? {};
  const requiredFields = new Set(tool.inputSchema?.required ?? []);
  const entries = Object.entries(properties);
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({});
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({});

  const updateField = (name: string, value: unknown) => {
    onChange({ ...values, [name]: value });
  };

  if (entries.length === 0) {
    return (
      <div className="schema-empty">
        This tool takes no input parameters. Click <strong>Run Tool</strong> to execute it.
      </div>
    );
  }

  return (
    <div className="schema-form">
      {entries.map(([name, prop]) => {
        const isRequired = requiredFields.has(name);
        const type = resolveType(prop);
        const rawVal = values[name];

        return (
          <div key={name} className="schema-field">
            <div className="schema-field-header">
              <label className="schema-label" htmlFor={`field-${name}`}>
                <span>{name}</span>
                {isRequired && <span className="schema-required">*</span>}
              </label>
              <span className="schema-type-badge">
                {prop.enum ? "enum" : type}
              </span>
            </div>

            {prop.description && <p className="schema-desc">{prop.description}</p>}

            {/* 1. Enum -> Segmented button row */}
            {Array.isArray(prop.enum) && prop.enum.length > 0 ? (
              <div className="seg-group" role="group" aria-label={name}>
                {prop.enum.map((option) => {
                  const optionStr = String(option);
                  const active = String(rawVal ?? "") === optionStr;
                  return (
                    <button
                      key={optionStr}
                      type="button"
                      disabled={disabled}
                      className={`seg-btn ${active ? "seg-btn-active" : ""}`}
                      onClick={() => updateField(name, option)}
                    >
                      {optionStr}
                    </button>
                  );
                })}
              </div>
            ) : type === "boolean" ? (
              /* 2. Boolean -> Toggle switch */
              <button
                id={`field-${name}`}
                type="button"
                role="switch"
                aria-checked={Boolean(rawVal)}
                disabled={disabled}
                className={`toggle-switch ${Boolean(rawVal) ? "toggle-switch-on" : ""}`}
                onClick={() => updateField(name, !Boolean(rawVal))}
              >
                <span className="toggle-thumb" />
                <span className="toggle-text">{Boolean(rawVal) ? "True" : "False"}</span>
              </button>
            ) : type === "number" || type === "integer" ? (
              /* 3. Number / Integer -> Slider + numeric input when bounded, else numeric input */
              typeof prop.minimum === "number" && typeof prop.maximum === "number" ? (
                <div className="slider-row">
                  <input
                    id={`field-${name}`}
                    type="range"
                    step={type === "integer" ? "1" : "any"}
                    min={prop.minimum}
                    max={prop.maximum}
                    disabled={disabled}
                    className="schema-slider"
                    value={
                      typeof rawVal === "number"
                        ? rawVal
                        : typeof prop.default === "number"
                          ? prop.default
                          : prop.minimum
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      const parsed = type === "integer" ? parseInt(v, 10) : parseFloat(v);
                      updateField(name, Number.isNaN(parsed) ? prop.minimum : parsed);
                    }}
                  />
                  <input
                    type="number"
                    step={type === "integer" ? "1" : "any"}
                    min={prop.minimum}
                    max={prop.maximum}
                    disabled={disabled}
                    className="slider-value-input"
                    value={rawVal === undefined || rawVal === null ? "" : String(rawVal)}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "") {
                        updateField(name, "");
                      } else {
                        const parsed = type === "integer" ? parseInt(v, 10) : parseFloat(v);
                        updateField(name, Number.isNaN(parsed) ? "" : parsed);
                      }
                    }}
                  />
                </div>
              ) : (
                <input
                  id={`field-${name}`}
                  type="number"
                  step={type === "integer" ? "1" : "any"}
                  min={prop.minimum}
                  max={prop.maximum}
                  disabled={disabled}
                  className="schema-input"
                  value={rawVal === undefined || rawVal === null ? "" : String(rawVal)}
                  placeholder={prop.default !== undefined ? String(prop.default) : `Enter ${type}...`}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "") {
                      updateField(name, "");
                    } else {
                      const parsed = type === "integer" ? parseInt(v, 10) : parseFloat(v);
                      updateField(name, Number.isNaN(parsed) ? "" : parsed);
                    }
                  }}
                />
              )
            ) : type === "array" || type === "object" ? (
              /* 4. Array / Object -> Formatted JSON textarea */
              <div>
                <textarea
                  id={`field-${name}`}
                  rows={4}
                  disabled={disabled}
                  className={`schema-textarea schema-mono ${jsonErrors[name] ? "schema-input-error" : ""}`}
                  value={
                    jsonDrafts[name] ??
                    (rawVal !== undefined ? JSON.stringify(rawVal, null, 2) : type === "array" ? "[]" : "{}")
                  }
                  onChange={(e) => {
                    const text = e.target.value;
                    setJsonDrafts((prev) => ({ ...prev, [name]: text }));
                    try {
                      const parsed = JSON.parse(text);
                      setJsonErrors((prev) => {
                        const next = { ...prev };
                        delete next[name];
                        return next;
                      });
                      setJsonDrafts((prev) => {
                        const next = { ...prev };
                        delete next[name];
                        return next;
                      });
                      updateField(name, parsed);
                    } catch {
                      setJsonErrors((prev) => ({ ...prev, [name]: "Invalid JSON" }));
                    }
                  }}
                />
                {jsonErrors[name] && <p className="schema-error-text">{jsonErrors[name]}</p>}
              </div>
            ) : isFileHint(name, prop) ? (
              /* 5. String with file/path hints -> File drop zone + path input */
              <div className="file-field">
                <label
                  className="file-dropzone"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      updateField(name, file.name);
                    }
                  }}
                >
                  <input
                    type="file"
                    disabled={disabled}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        updateField(name, file.name);
                      }
                    }}
                  />
                  <span>Drop a file or click to pick</span>
                </label>
                <input
                  id={`field-${name}`}
                  type="text"
                  disabled={disabled}
                  className="schema-input"
                  value={rawVal === undefined || rawVal === null ? "" : String(rawVal)}
                  placeholder="/path/to/file or filename"
                  onChange={(e) => updateField(name, e.target.value)}
                />
              </div>
            ) : isLongTextHint(name, prop) ? (
              /* 6a. Long string -> Textarea */
              <textarea
                id={`field-${name}`}
                rows={3}
                disabled={disabled}
                className="schema-textarea"
                value={rawVal === undefined || rawVal === null ? "" : String(rawVal)}
                placeholder={prop.default !== undefined ? String(prop.default) : `Enter ${name}...`}
                onChange={(e) => updateField(name, e.target.value)}
              />
            ) : (
              /* 6b. Default string -> Text input */
              <input
                id={`field-${name}`}
                type="text"
                disabled={disabled}
                className="schema-input"
                value={rawVal === undefined || rawVal === null ? "" : String(rawVal)}
                placeholder={prop.default !== undefined ? String(prop.default) : `Enter ${name}...`}
                onChange={(e) => updateField(name, e.target.value)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
