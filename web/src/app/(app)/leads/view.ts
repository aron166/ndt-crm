/**
 * No view in the address = the list, on every device: the sale line above it shows the stages the board used to be
 * opened for, and a finger cannot drag cards. ?view=board opens the board anywhere.
 */
export const opensAsList = (view: string | undefined): boolean => view === "queue" || view == null;
