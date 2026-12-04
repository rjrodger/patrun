import { Gex } from 'gex';
type PatrunValue = string | number | boolean | null | undefined;
type PatrunPattern = {
    [key: string]: PatrunValue;
};
type PatrunPatternOf<P> = {
    [K in keyof P as Exclude<K, symbol>]?: PatrunValue;
};
type PatrunQuery = {
    [key: string]: any;
};
/** @deprecated Use `PatrunQuery`. */
type PatrunSubject = PatrunQuery;
interface PatrunOptions {
    gex?: boolean;
    interval?: boolean;
    order?: readonly string[];
}
type PatrunFind<Data = any, Found = Data> = (this: PatrunRouter<Data, Found>, query: PatrunQuery, data: Data) => Found;
type PatrunRemove<Data = any> = (pattern: PatrunPattern, data: Data) => boolean | void;
type PatrunCustomizer<Data = any, Found = Data> = ((this: PatrunRouter<Data, Found>, pattern: {
    [key: string]: any;
}, data: Data | null | undefined) => void | PatrunFind<Data, Found> | {
    find?: PatrunFind<Data, Found>;
    remove?: PatrunRemove<Data>;
}) & PatrunOptions;
interface PatrunEntry<Data = any, Found = Data> {
    pattern: {
        [key: string]: string;
    };
    data: Data;
    find?: PatrunFind<Data, Found>;
}
interface PatrunRouter<Data = any, Found = Data> {
    add<P extends object & PatrunPatternOf<P>>(pattern: P, data?: Data | null): this;
    find(query: PatrunQuery, exact?: boolean | null, collect?: false | null): Found | null;
    find(query: PatrunQuery, exact: boolean | null | undefined, collect: true): Data[];
    find(query: PatrunQuery, exact: boolean | null | undefined, collect: boolean): Found | null | Data[];
    findExact(query: PatrunQuery): Found | null;
    findexact(query: PatrunQuery): Found | null;
    collect(query: PatrunQuery): Data[];
    collectExact(query: PatrunQuery): Data[];
    remove<P extends object & PatrunPatternOf<P>>(pattern: P): void;
    get<P extends object & PatrunPatternOf<P>>(pattern: P): Data | null;
    list<P extends object & PatrunPatternOf<P>>(part?: P | null, exact?: boolean): PatrunEntry<Data, Found>[];
    toString(formatter?: (data: Data) => string, tree?: boolean): string;
    toString(tree: boolean): string;
    inspect(formatter?: (data: Data) => string, tree?: boolean): string;
    inspect(tree: boolean): string;
    toJSON(indent?: number | string): string;
    top(): any;
}
interface PatrunMaker {
    <Data = any, Found = Data>(custom?: PatrunOptions | PatrunCustomizer<Data, Found> | null): PatrunRouter<Data, Found>;
    new <Data = any, Found = Data>(custom?: PatrunOptions | PatrunCustomizer<Data, Found> | null): PatrunRouter<Data, Found>;
}
declare const TypedMake: PatrunMaker;
declare const TypedPatrun: PatrunMaker;
export default TypedMake;
export { TypedPatrun as Patrun, Gex };
export type { PatrunRouter, PatrunMaker, PatrunOptions, PatrunCustomizer, PatrunPattern, PatrunPatternOf, PatrunQuery, PatrunSubject, PatrunValue, PatrunEntry, PatrunFind, PatrunRemove, };
