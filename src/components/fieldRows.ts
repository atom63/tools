import { createContext, useContext } from 'react'

/** On inside a desktop inspector: label, control and value share one line. Off (the phone): the label stands over its control. */
export const FieldRows = createContext(false)

/** Whether a labelled control is laid out as a row here. */
export const useFieldRows = () => useContext(FieldRows)
