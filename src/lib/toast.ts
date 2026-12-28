import { toast as sonner } from "sonner";

export const toast = {
  success(message: string) {
    sonner.success(message);
  },
  error(message: string) {
    sonner.error(message);
  },
  conflict(message = "Someone else changed this record. Refresh to continue.") {
    sonner.warning(message, { duration: 6000 });
  },
  info(message: string) {
    sonner.message(message);
  },
};