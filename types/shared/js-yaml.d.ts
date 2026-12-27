/**
 * Minimal ambient declaration for js-yaml's YAML parser used by the workflow tests.
 * The upstream package does not ship TypeScript types without @types/js-yaml.
 */
declare module "js-yaml" {
    export function load(input: string): unknown;
    export function load(input: string, options?: Record<string, unknown>): unknown;
    export function dump(value: unknown, options?: Record<string, unknown>): string;
    const yaml: {
        load: typeof load;
        dump: typeof dump;
    };
    export default yaml;
}
