/**
 * Modal text editing for spatial Input and TextArea fields: the editor contract the interaction router
 * opens on Use, and a default editor built from an injected `@minecraft/server-ui` module that shows a
 * native form with one text box, Confirm and Cancel.
 *
 * @module bedform/Spatial/TextEditor
 *
 * @file      TextEditor.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Default editor texts. Title is used when a field has no EditorTitle, and Label when it has neither
 * EditorLabel nor Placeholder.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DefaultText = Object.freeze({
    Cancel: "Cancel",
    Confirm: "Confirm",
    Label: "Text",
    Title: "Edit text"
} as const);

/**
 * One request to edit a field's text for one player. Player is the native player that used the field.
 * Value is the field's committed text, already limited to MaxLength. OnInput receives each draft as
 * the player types, after MaxLength is applied.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Request {
    readonly Player: unknown;
    readonly Value: string;
    readonly Multiline: boolean;
    readonly Title: string;
    readonly Label: string;
    readonly Placeholder?: string;
    readonly MaxLength?: number;
    readonly OnInput: (value: string) => void;
}

/**
 * How an editor closed. A confirmed Value is the final draft; otherwise it is the original value.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Result {
    readonly Outcome: "confirm" | "cancel" | "busy" | "error";
    readonly Value: string;
    readonly Error?: unknown;
}

/**
 * An open editor. Result settles once when the editor closes, and Close dismisses it early.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Session {
    readonly Result: Promise<Result>;
    readonly Close: () => void;
}

/**
 * Opens a modal editor for one request. The interaction router calls it outside restricted execution.
 *
 * @category Interface
 * @since 1.0.0
 */
export type Editor = (request: Request) => Session;

/**
 * The `@minecraft/server-ui` ObservableString capabilities the default editor uses.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface ObservableString {
    getData(): string;
    setData(data: string): void;
    subscribe(callback: (data: string) => void): (data: string) => void;
    unsubscribe(callback: (data: string) => void): boolean;
}

/**
 * The `@minecraft/server-ui` CustomForm capabilities the default editor uses.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface Form {
    textField(label: string, text: never, options?: never): unknown;
    button(label: string, onClick: () => void): unknown;
    show(): Promise<string>;
    close(): void;
    isShowing(): boolean;
}

/**
 * The parts of the `@minecraft/server-ui` module the default editor uses; pass the module namespace.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface ServerUI {
    readonly CustomForm: new (player: never, title: string) => Form;
    readonly ObservableString: new (data: string, options: ServerUI.ObservableOptions) => ObservableString;
}

export namespace ServerUI
{
    /**
     * Native observable options; the editor's draft is always client writable.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface ObservableOptions
    {
        clientWritable: boolean;
    }
}

/**
 * Default editor options: the texts of its Confirm and Cancel buttons.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Options {
    readonly Confirm?: string;
    readonly Cancel?: string;
}

/**
 * Limits a draft to a maximum number of UTF-16 code units without splitting a surrogate pair.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Limit(value: string, maxLength: number | undefined): string
{
    if (maxLength === undefined || value.length <= maxLength)
    {
        return value;
    }

    const cut = value.slice(0, maxLength);
    return /[\uD800-\uDBFF]$/u.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * Creates the default editor from an injected `@minecraft/server-ui` module, typically
 * `import * as ServerUI from "@minecraft/server-ui"`. Each request shows a CustomForm titled by the
 * request with one client-writable text box, then Confirm and Cancel buttons; dismissing the form
 * cancels. Drafts beyond MaxLength are written back truncated. The form's text box is a single line,
 * so a multiline request edits its value as one line. A player busy with another screen gets the
 * "busy" outcome, and a form that fails to show gets "error".
 *
 * @throws { TypeError } If the module lacks CustomForm or ObservableString, or a button text is empty.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Create(ui: ServerUI, options: Options = {}): Editor
{
    if (typeof ui?.CustomForm !== "function" || typeof ui.ObservableString !== "function")
    {
        throw new TypeError("TextEditor.Create requires the @minecraft/server-ui module.");
    }

    const confirm = options.Confirm ?? DefaultText.Confirm;
    const cancel = options.Cancel ?? DefaultText.Cancel;
    if (typeof confirm !== "string" || !confirm || typeof cancel !== "string" || !cancel)
    {
        throw new TypeError("TextEditor button texts must be nonempty strings.");
    }

    return (request: Request): Session =>
    {
        const original = Limit(request.Value, request.MaxLength);
        const text = new ui.ObservableString(original, { clientWritable: true });
        const form = new ui.CustomForm(request.Player as never, request.Title);
        let confirmed = false;
        const close = (): void =>
        {
            try
            {
                if (form.isShowing())
                {
                    form.close();
                }
            }
            catch
            {
                /* The form already closed, or its player left. */
            }
        };

        const listener = text.subscribe((value: string): void =>
        {
            const limited = Limit(value, request.MaxLength);
            if (limited !== value)
            {
                // Writing back notifies again with the limited draft.
                text.setData(limited);
                return;
            }

            request.OnInput(value);
        });
        form.textField(request.Label, text as never);
        form.button(confirm, (): void =>
        {
            confirmed = true;
            close();
        });
        form.button(cancel, close);
        const settle = (outcome: Result["Outcome"], value: string, error?: unknown): Result =>
        {
            text.unsubscribe(listener);
            return Object.freeze({ Outcome: outcome,
                Value: value,
                ...(error === undefined ? {} : { Error: error }) });
        };

        let shown: Promise<string>;
        try
        {
            shown = form.show();
        }
        catch (error)
        {
            shown = Promise.reject(error);
        }

        const result = shown.then(
            (reason: string): Result => reason === "UserBusy"
                ? settle("busy", original)
                : confirmed
                    ? settle("confirm", Limit(text.getData(), request.MaxLength))
                    : settle("cancel", original),
            (error: unknown): Result => settle("error", original, error)
        );
        return Object.freeze({ Close: close,
            Result: result });
    };
}
