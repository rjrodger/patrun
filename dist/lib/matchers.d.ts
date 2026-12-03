export interface Matcher {
    make(key: string, fix: any): MatchValue | undefined;
    ask?(key: string, fix: any): MatchValue | undefined;
    scan(mvs: MatchValue[], opts?: any): ScanResult;
}
export interface ScanResult {
    complete: boolean;
    sound: boolean;
    gaps: any[];
    overs: any[];
    why?: string;
}
export interface MatchValue {
    match(val: any): boolean;
    same(mv: MatchValue | undefined): boolean;
    kind: string;
    fix: any;
    meta: any;
    keymap?: any;
}
export declare function codecmp(a: string, b: string): number;
export declare function decimal(text: any): number;
export declare function mvcmp(a: MatchValue, b: MatchValue): number;
export declare function globrank(fix: string): number[];
type Piece = [number, number, number, number];
export declare function intervalpieces(meta: any): Piece[];
export interface Place {
    kind: number;
    lo: number;
    hi: number;
    way: number;
    start: number;
    ends: number;
}
export declare function intervalplace(meta: any): Place;
export declare class GexMatcher implements Matcher {
    constructor();
    make(key: string, fix: any): MatchValue | undefined;
    ask(key: string, fix: any): MatchValue | undefined;
    scan(mvs: MatchValue[], opts?: any): ScanResult;
}
export declare class IntervalMatcher implements Matcher {
    #private;
    kind: string;
    constructor();
    static normop: (op: string) => string | null;
    make(key: string, fix: any): MatchValue | undefined;
    scan(mvs: MatchValue[], opts?: any): ScanResult;
    half_intervals(mvs: MatchValue[]): any[];
}
export {};
