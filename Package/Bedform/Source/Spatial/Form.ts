/**
 * Typed React state, validation and submission bindings for spatial controls.
 *
 * @module bedform/Spatial/Form
 *
 * @file      Form.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Activation, ButtonProps, FieldStatus } from "./ComponentTypes.js";
import { Core } from "./Internal/React/Core.js";

/**
 * A validator's feedback for one field. Error blocks submission. Warning and success are advisory.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Issue
{
    readonly Message?: string;
    readonly Status: Exclude<FieldStatus, "idle">;
}

/**
 * Validation feedback keyed by the form's field names.
 *
 * @category Model
 * @since 1.0.0
 */
export type Issues<Values extends object> = Readonly<Partial<Record<keyof Values, Issue>>>;

/**
 * Current submission state. Editing or resetting clears a settled result.
 *
 * @category Model
 * @since 1.0.0
 */
export type SubmitStatus = "idle" | "submitting" | "invalid" | "success" | "error";

/**
 * Outcome of one submit request. A concurrent request reports busy immediately.
 *
 * @category Model
 * @since 1.0.0
 */
export type SubmitResult = "busy" | "invalid" | "success" | "error";

/**
 * Initial values are a plain record. Values are treated as immutable and copied shallowly.
 * Validation runs on submission. OnSubmit receives the submitted values and any Button activation.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Options<Values extends object>
{
    readonly InitialValues: Values;
    readonly OnSubmit: (
        values: Readonly<NoInfer<Values>>, event: Activation | undefined
    ) => void | PromiseLike<void>;
    readonly Validate?: (values: Readonly<NoInfer<Values>>) => Issues<NoInfer<Values>>;
}

/**
 * Form values and feedback for the current render. SetValue records an edit and clears validation
 * when the value changes. Reset restores the mount-time values. Submit reads the latest values,
 * including edits made before React commits. A pending submission keeps its original snapshot.
 *
 * @category Model
 * @since 1.0.0
 */
export interface State<Values extends object>
{
    readonly Dirty: boolean;
    readonly InitialValues: Readonly<Values>;
    readonly Issues: Issues<Values>;
    readonly Reset: () => void;
    readonly SetValue: <Name extends keyof Values>(name: Name, value: NoInfer<Values[Name]>) => void;
    readonly Submit: (event?: Activation) => Promise<SubmitResult>;
    readonly SubmitError: unknown;
    readonly SubmitStatus: SubmitStatus;
    readonly Touched: ReadonlySet<keyof Values>;
    readonly Values: Readonly<Values>;
}

/**
 * Committed values, field edits and submission feedback tracked by the hook.
 *
 * @category Model
 * @since 1.0.0
 */
type Snapshot<Values extends object> = Pick<State<Values>,
    "Issues" | "SubmitError" | "SubmitStatus" | "Touched" | "Values">;

const NoIssues = Object.freeze({});

/**
 * Creates an independent spatial form instance for the mounted React component.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
export function useForm<Values extends object>(options: Options<Values>): State<Values>
{
    const noIssues = NoIssues as Issues<Values>;
    const [ initial ] = Core.useState<Readonly<Values>>(() => ({ ...options.InitialValues }));
    const [ snapshot, setSnapshot ] = Core.useState<Snapshot<Values>>(() => ({
        Issues: noIssues,
        SubmitError: undefined,
        SubmitStatus: "idle",
        Touched: new Set(),
        Values: initial
    }));
    const current = Core.useRef(snapshot);
    const publish = Core.useCallback((next: Snapshot<Values>): void =>
    {
        current.current = next;
        setSnapshot(next);
    }, []);

    const setValue: State<Values>["SetValue"] = Core.useCallback(<Name extends keyof Values>(
        name: Name, value: NoInfer<Values[Name]>
    ): void =>
    {
        const previous = current.current;
        const touched = new Set(previous.Touched).add(name);
        if (Object.is(previous.Values[name], value))
        {
            if (!previous.Touched.has(name))
            {
                publish({ ...previous,
                    Touched: touched });
            }

            return;
        }

        publish({
            Issues: noIssues,
            SubmitError: undefined,
            SubmitStatus: previous.SubmitStatus === "submitting" ? "submitting" : "idle",
            Touched: touched,
            Values: { ...previous.Values,
                [name]: value }
        });
    }, [ noIssues, publish ]);

    const reset = Core.useCallback((): void =>
    {
        publish({
            Issues: noIssues,
            SubmitError: undefined,
            SubmitStatus: current.current.SubmitStatus === "submitting" ? "submitting" : "idle",
            Touched: new Set(),
            Values: { ...initial }
        });
    }, [ initial, noIssues, publish ]);

    const { OnSubmit, Validate } = options;
    const submit = Core.useCallback(async (event?: Activation): Promise<SubmitResult> =>
    {
        const previous = current.current;
        if (previous.SubmitStatus === "submitting")
        {
            return "busy";
        }

        const values = previous.Values;
        publish({ ...previous,
            SubmitError: undefined,
            SubmitStatus: "submitting" });

        let issues: Issues<Values> = noIssues;
        let result: Exclude<SubmitResult, "busy"> = "invalid";
        let error: unknown;
        try
        {
            issues = Validate?.(values) ?? noIssues;
            const invalid = Reflect.ownKeys(issues).some((key: PropertyKey) =>
                issues[key as keyof Values]?.Status === "error");
            if (!invalid)
            {
                await OnSubmit(values, event);
                result = "success";
            }
        }
        catch (cause)
        {
            error = cause;
            result = "error";
        }

        const latest = current.current;
        publish(latest.Values === values
            ? { ...latest,
                Issues: issues,
                SubmitError: error,
                SubmitStatus: result }
            : { ...latest,
                SubmitStatus: "idle" });
        return result;
    }, [ OnSubmit, Validate, noIssues, publish ]);

    return {
        ...snapshot,
        Dirty: Reflect.ownKeys(snapshot.Values).some((key: PropertyKey) =>
            !Object.is(snapshot.Values[key as keyof Values], initial[key as keyof Values])),
        InitialValues: initial,
        Reset: reset,
        SetValue: setValue,
        Submit: submit
    };
}

/**
 * One field's controlled value, change handler and validation feedback.
 * Value binds to Input, TextArea and Slider. For Toggle, bind Value to Checked.
 *
 * @category Model
 * @since 1.0.0
 */
export interface FieldBinding<Value>
{
    readonly Dirty: boolean;
    readonly Message: string | undefined;
    readonly OnChange: (value: Value) => void;
    readonly Status: FieldStatus;
    readonly Touched: boolean;
    readonly Value: Value;
}

/**
 * Binds one named field to an existing form. Use Status and Message on the Field wrapper.
 *
 * @category Accessor
 * @since 1.0.0
 */
export function useField<Values extends object, Name extends keyof Values>(
    form: State<Values>,
    name: Name
): FieldBinding<Values[Name]>
{
    const { SetValue } = form;
    const onChange = Core.useCallback((value: Values[Name]): void => SetValue(name, value), [
        SetValue, name
    ]);
    const issue = Object.hasOwn(form.Issues, name) ? form.Issues[name] : undefined;
    const value = form.Values[name];
    return {
        Dirty: !Object.is(value, form.InitialValues[name]),
        Message: issue?.Message,
        OnChange: onChange,
        Status: issue?.Status ?? "idle",
        Touched: form.Touched.has(name),
        Value: value
    };
}

/**
 * Binds submission to a spatial Button and disables it while a request is pending.
 *
 * @category Accessor
 * @since 1.0.0
 */
export function useSubmit(
    form: Pick<State<object>, "Submit" | "SubmitStatus">
): Required<Pick<ButtonProps, "Disabled" | "OnActivate">>
{
    const { Submit } = form;
    const onActivate = Core.useCallback((event: Activation): void =>
    {
        void Submit(event);
    }, [ Submit ]);
    return { Disabled: form.SubmitStatus === "submitting",
        OnActivate: onActivate };
}
