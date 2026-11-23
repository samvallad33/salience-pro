declare module 'onnxruntime-web/wasm' {
  export interface Tensor {
    readonly type: string;
    readonly data: Float32Array | Int32Array | BigInt64Array | Uint8Array;
    readonly dims: readonly number[];
  }
  export const Tensor: {
    new (
      type: 'float32' | 'int64' | 'int32' | 'uint8',
      data: Float32Array | BigInt64Array | Int32Array | Uint8Array,
      dims?: readonly number[]
    ): Tensor;
  };
  export interface InferenceSession {
    readonly inputNames: readonly string[];
    readonly outputNames: readonly string[];
    run(feeds: Record<string, Tensor>): Promise<Record<string, Tensor>>;
    release(): Promise<void>;
  }
  export const InferenceSession: {
    create(
      bufferOrPath: Uint8Array | ArrayBuffer | string,
      options?: {
        executionProviders?: string[];
        graphOptimizationLevel?: 'disabled' | 'basic' | 'extended' | 'all';
      }
    ): Promise<InferenceSession>;
  };
  export const env: {
    wasm: {
      wasmPaths?: string | Record<string, string>;
      numThreads?: number;
      simd?: boolean;
    };
  };
}
