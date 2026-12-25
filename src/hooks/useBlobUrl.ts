import { useEffect, useState } from 'react';
import { getBlobObjectUrl } from '../storage/db';

export function useBlobUrl(blobKey: string | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blobKey) {
      setUrl(null);
      return;
    }
    let alive = true;
    getBlobObjectUrl(blobKey).then((resolved) => {
      if (alive) setUrl(resolved);
    });
    return () => {
      alive = false;
    };
  }, [blobKey]);

  return url;
}
