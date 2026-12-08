type PatrunValue = string | number | boolean;
type PatrunPattern = {
    [key: string]: PatrunValue;
};
type PatrunPatternOf<P> = {
    [K in keyof P as K]: K extends symbol ? never : P[K] extends PatrunValue ? P[K] : PatrunValue;
};
type PatrunQuery = {
    [key: string]: any;
};
/** @deprecated Use `PatrunQuery`. */
type PatrunSubject = PatrunQuery;
interface PatrunOptions {
    gex?: boolean | readonly string[] | null;
    interval?: boolean | readonly string[] | null;
    order?: readonly string[] | null;
}
interface PatrunEntry<Data = unknown> {
    pattern: {
        [key: string]: PatrunValue;
    };
    data: Data;
}
interface PatrunRouter<Data = unknown> {
    add<P extends object & PatrunPatternOf<P>>(pattern: P, data: Data & {}): this;
    find(query: PatrunQuery): Data | null;
    findExact(query: PatrunQuery): Data | null;
    collect(query: PatrunQuery): Data[];
    collectExact(query: PatrunQuery): Data[];
    matches(query: PatrunQuery): PatrunEntry<Data>[];
    get<P extends object & PatrunPatternOf<P>>(pattern: P): Data | null;
    remove<P extends object & PatrunPatternOf<P>>(pattern: P): boolean;
    list<P extends object & PatrunPatternOf<P>>(part?: P | null): PatrunEntry<Data>[];
    listExact<P extends object & PatrunPatternOf<P>>(part?: P | null): PatrunEntry<Data>[];
    toString(formatter?: (data: Data) => string): string;
    toTree(formatter?: (data: Data) => string): string;
    toJSON(): PatrunEntry<Data>[];
}
interface PatrunMaker {
    <Data = unknown>(options?: PatrunOptions | null): PatrunRouter<Data>;
    new <Data = unknown>(options?: PatrunOptions | null): PatrunRouter<Data>;
}
declare const TypedMake: PatrunMaker;
export default TypedMake;
export { TypedMake as Patrun };
export type { PatrunRouter, PatrunMaker, PatrunOptions, PatrunPattern, PatrunPatternOf, PatrunQuery, PatrunSubject, PatrunValue, PatrunEntry, };
