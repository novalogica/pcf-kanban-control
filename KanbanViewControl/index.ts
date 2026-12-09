import * as React from "react";
import { IInputs, IOutputs } from "./generated/ManifestTypes";
import App from "./App";
import { logBuildInfo } from "./version";

export class KanbanViewControl implements ComponentFramework.ReactControl<IInputs, IOutputs> {

    constructor() { }

    public init(
        context: ComponentFramework.Context<IInputs>,
        notifyOutputChanged: () => void,
        _: ComponentFramework.Dictionary
    ): void {
        logBuildInfo();
        context.mode.trackContainerResize(true);
    }

    public updateView(context: ComponentFramework.Context<IInputs>): React.ReactElement {
        return React.createElement(App, { 
            context,  
            notificationPosition: context.parameters.notificationPosition?.raw
        });

    }

    public getOutputs(): IOutputs {
        return { };
    }

    public destroy(): void {
        // ReactControl: the PCF platform unmounts the element returned by updateView.
        // There is no DOM container of our own here
        // and no manually registered listeners to clean up.
    }
}
