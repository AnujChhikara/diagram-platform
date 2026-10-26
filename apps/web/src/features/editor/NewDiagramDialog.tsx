import * as React from "react";
import { useState } from "react";
import { KINDS } from "@dg/model/kinds";
import { Input } from "../../components/ui/input.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select.tsx";

export function NewDiagramDialog() {
  const [kind, setKind] = useState<string>("sequence");
  const [dialogNode, setDialogNode] = useState<HTMLDialogElement | null>(null);

  return (
    <dialog
      id="new-file-dialog"
      ref={setDialogNode}
      aria-labelledby="new-file-title"
      aria-describedby="new-file-hint"
      className="rounded-2xl w-[min(460px,calc(100%-32px))]"
      onCancel={(e) => {
        e.currentTarget.returnValue = "cancel";
      }}
    >
      <form
        method="dialog"
        className="dialog-body new-file-form"
        onReset={() => setKind("sequence")}
      >
        <h2 id="new-file-title" className="text-xl font-semibold tracking-tight">New diagram</h2>

        <label htmlFor="new-file-name" className="field">
          File name
          <Input
            id="new-file-name"
            name="name"
            required
            pattern="[A-Za-z0-9_.\/\-]+"
            placeholder="checkout-flow"
            autoComplete="off"
            className="rounded-xl"
          />
          <span id="new-file-hint" className="field-hint">
            Letters, numbers, dashes. <code>.dg</code> is added for you.
          </span>
        </label>

        <label htmlFor="new-file-kind" className="field">
          Kind
          <input type="hidden" name="kind" value={kind} />
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger
              id="new-file-kind"
              aria-label="Kind"
              className="rounded-xl min-h-[44px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              portalContainer={dialogNode}
              className="rounded-xl max-h-[var(--radix-select-content-available-height)]"
            >
              {Object.values(KINDS).map((spec) => (
                <SelectItem key={spec.kind} value={spec.kind}>
                  {spec.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <div className="dialog-actions flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (dialogNode) {
                dialogNode.returnValue = "cancel";
                dialogNode.close();
              }
            }}
          >
            Cancel
          </Button>
          <Button type="submit" value="create">
            Create
          </Button>
        </div>
      </form>
    </dialog>
  );
}
