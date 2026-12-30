type Layer = {
    modules: string[];
    uses: string[];
    packages?: string[];
};

declare const layers: Record<string, Layer>;

export = layers;
