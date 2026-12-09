import { ToastOptions } from "react-hot-toast"

/** Cards shown per column at first; more load when scrolling down. */
export const INITIAL_CARDS_VISIBLE = 30;
/** This many more cards are shown when the bottom area is reached. */
export const LOAD_MORE_CARDS_COUNT = 30;
/** Distance from the bottom scroll edge (px) at which more cards load. */
export const SCROLL_LOAD_THRESHOLD_PX = 150;

export const unlocatedColumn = {
  key: "unallocated",
  id: "unallocated", 
  label: "Unallocated",
  title: "Unallocated", 
  order: 0
}

export const toastOptions: ToastOptions = {
  style: {
      borderRadius: 2,
      padding: 16
  },
  duration: 5000
}