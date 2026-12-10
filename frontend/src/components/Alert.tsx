import { ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog";

interface IProps {
  triggerComponent: ReactNode;
  children: ReactNode;
  title: string;
  description?: string;
}

export default function Alert({
  triggerComponent,
  title,
  children,
  description,
}: IProps) {
  return (
    <Dialog>
      <DialogTrigger className="flex-row items-center gap-x-2 ">
        {triggerComponent}
      </DialogTrigger>

      <DialogContent
        className="bg-background border-border items-center p-4"

        showCloseButton={false}
      >
        <DialogTitle>{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
