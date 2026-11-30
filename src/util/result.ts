import { Notice } from "obsidian"

export function success<Success, Failure>(value: Success): Result<Success, Failure> {
    return new Result<Success, Failure>(value, false)
}

export function failure<Success, Failure>(failure: Failure): Result<Success, Failure> {
    return new Result<Success, Failure>(failure, true)
}

export function catchErrors<Success>(run: () => Success, withStack: "withStack"|"withoutStack" = "withStack"): Result<Success, string> {
    try {
        return success<Success, string>(run())
    } catch (error) {
        const err = error as Error | null | undefined
        return failure<Success, string>(((withStack === "withStack") ? err?.stack : err?.message) ?? "Unknown error")
    }
}

export class Result<Success, Failure> {
    value: Success|Failure
    _isFailure: boolean

    constructor(value: Success|Failure, isFailure: boolean) {
        this.value = value
        this._isFailure = isFailure
    }

    andThen<Success2>(fn: (it: Success) => Result<Success2, Failure>): Result<Success2, Failure> {
        if (this._isFailure) {
            return failure<Success2, Failure>(this.value as Failure)
        } else {
            return fn(this.value as Success)
        }
    }

    match<Return>(handleSuccess: (it: Success) => Return, handleFailure: (it: Failure) => Return): Return {
        if (this._isFailure) {
            return handleFailure(this.value as Failure)
        } else {
            return handleSuccess(this.value as Success)
        }
    }

    map<Success2, Failure2>(transformSuccess: (it: Success) => Success2, transformFailure: (it: Failure) => Failure2): Result<Success2, Failure2> {
        if (this._isFailure) {
            return failure<Success2, Failure2>(transformFailure(this.value as Failure))
        } else {
            return success<Success2, Failure2>(transformSuccess(this.value as Success))
        }
    }

    mapSuccess<Success2>(transformSuccess: (it: Success) => Success2): Result<Success2, Failure> {
        return this.map(transformSuccess, (it: Failure) => it)
    }

    mapFailure<Failure2>(transformFailure: (it: Failure) => Failure2): Result<Success, Failure2> {
        return this.map((it: Success) => it, transformFailure)
    }

    isSuccess(): boolean {
        return !this._isFailure
    }

    isFailure(): boolean {
        return this._isFailure
    }

    getOr(defaultValue: Success): Success {
        if (this.isSuccess()) {
            return this.value as Success
        } else {
            return defaultValue
        }
    }

    getOrElse(fallbackFn: (failure: Failure) => Success): Success {
        if (this.isSuccess()) {
            return this.value as Success
        } else {
            return fallbackFn(this.value as Failure)
        }
    }

    onFailure(sideEffect: (failure: Failure) => void): Result<Success, Failure> {
        if (this.isFailure()) {
            sideEffect(this.value as Failure)
        }
        return this
    }

    onSuccess(sideEffect: (success: Success) => void): Result<Success, Failure> {
        if (this.isSuccess()) {
            sideEffect(this.value as Success)
        }
        return this
    }


    getOrThrow: GetOrThrowType<Success, Failure> = (() => {
        return this.match(
            success => success,
            failure => {
                if (failure instanceof Error) {
                    throw failure
                } else if (typeof failure === "string") {
                    throw new Error(failure)
                } else {
                    throw new Error(String(failure))
                }
            }
        )
    }) as GetOrThrowType<Success, Failure>

    toNullable(): Success|null {
        if (this.isSuccess()) {
            return this.value as Success
        } else {
            return null
        }
    }

    toNullableFailure(): Failure|null {
        if (this.isFailure()) {
            return this.value as Failure
        } else {
            return null
        }
    }

    /**
     * Convert this result to `Success|null` and in the case of this result being a failure,
     * show an obsidian Notice containing the text stored in this results value (only if not empty string, not null and not undefined).
     * Optionally print the error message to the console as well.
     * (Therefore the function is only available to results with `Failure extends (string|null|undefined)`)
     */
    toNullableWithNotice: ToNullableWithNoticeType<Success, Failure> = ((printToConsole: boolean = false) => {
        return this.onFailure(failure => {
            if (failure !== undefined && failure !== null && (failure as unknown as string) !== "") {
                const msg = failure as unknown as string
                new Notice(msg)
                if (printToConsole) {
                    console.error(msg)
                }
            }
        }).toNullable()
    }) as ToNullableWithNoticeType<Success, Failure>

    unwrapPromise: UnwrapPromiseType<Success, Failure> = (async () => {
        if (this.isSuccess()) {
            return success(await Promise.resolve(this.value))
        } else {
            return failure(await Promise.resolve(this.value))
        }
    }) as UnwrapPromiseType<Success, Failure>
}

export function fromNullable<Success>(value: Success|null): Result<Success, null> {
    if (value === null) {
        return failure(null)
    } else {
        return success(value)
    }
}

export function fromNullish<Success>(value: Success|null|undefined): Result<Success, null|undefined> {
    if (value === null || value === undefined) {
        return failure(value as null|undefined)
    } else {
        return success(value)
    }
}

export function fromBoolean(value: boolean): Result<null, null> {
    if (value) {
        return success(null)
    } else {
        return failure(null)
    }
}

export function all<Success, Failure>(results: Result<Success, Failure>[]): Result<Success[], Failure> {
    return results.reduce(
        (acc, result, index, arr) => acc.andThen(accValue => result.mapSuccess(resultValue => append(accValue, resultValue))),
        success<Success[], Failure>([])
    )
}

export type Option<T> = Result<T, null>

export function some<T>(value: T): Option<T> {
    return success<T, null>(value)
}

export function nothing<T>(): Option<T> {
    return failure<T, null>(null)
}

type GetOrThrowType<Success, Failure> = Failure extends (Error|string) ? (() => Success) : never
type ToNullableWithNoticeType<Success, Failure> = Failure extends (string|null|undefined) ? ((printToConsole?: boolean) => Success|null) : never
type UnwrapPromiseType<Success, Failure> = Success extends Promise<infer NewSuccess> ? (Failure extends Promise<infer NewFailure> ? (() => Promise<Result<NewSuccess, NewFailure>>) : never) : never


// Array helper function
export function append<T>(array: T[], element: T): T[] {
    array.push(element)
    return array
}
