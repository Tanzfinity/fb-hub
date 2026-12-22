import Image, { type StaticImageData } from "next/image";

import styles from "./phone-band.module.css";

/** A phone drawn in CSS around a real screen of the app. */
export function PhoneFrame({
  shot,
  alt,
  sizes,
}: {
  shot: StaticImageData;
  alt: string;
  sizes: string;
}) {
  return (
    <div className={styles.phone}>
      <Image src={shot} alt={alt} sizes={sizes} className={styles.screen} />
    </div>
  );
}
