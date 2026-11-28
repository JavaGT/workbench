export interface AuthClientConfig {
    baseUrl: string;
    fetchImpl?: typeof globalThis.fetch;
}
export interface LoginResult {
    user: {
        id: string;
        username: string;
    };
}
export interface AuthClient {
    register(username: string, password: string): Promise<LoginResult>;
    login(username: string, password: string): Promise<LoginResult>;
    logout(): Promise<{
        ok: boolean;
    }>;
}
export declare function createAuthClient(config?: AuthClientConfig): AuthClient;
