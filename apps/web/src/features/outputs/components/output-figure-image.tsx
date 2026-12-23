'use client';

import { useState } from 'react';
import { Icon, Image, type ImageProps } from '@chakra-ui/react';
import { ImageIcon } from 'lucide-react';

/**
 * A figure, or a placeholder when its image cannot be loaded.
 */
export function OutputFigureImage({
  alt,
  ...props
}: ImageProps & { alt: string }) {
  const [unavailable, setUnavailable] = useState(false);

  return unavailable ? (
    <Icon
      as={ImageIcon}
      boxSize="5"
      color="fg.muted"
      {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
    />
  ) : (
    <Image
      loading="lazy"
      {...props}
      alt={alt}
      onError={() => setUnavailable(true)}
    />
  );
}
