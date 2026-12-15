import { createSlice } from '@reduxjs/toolkit';
import {
  fetchCCTPDstTokensReturned,
  fetchCrossChainSrcTokensReturned,
} from '../../actions/cctp.ts';
import {
  stepperAddStep,
  stepperReset,
  stepperSetBridgeStatus,
  stepperSetChainId,
  stepperSetCurrentStepZapDetails,
  stepperSetModel,
  stepperSetRecoveryExecution,
  stepperSetStepContent,
  stepperStart,
  stepperUpdateCurrentStep,
  stepperUpdateCurrentStepIndex,
} from '../../actions/wallet/stepper.ts';
import { StepContent, type StepperState } from './stepper-types.ts';

export const initialStepperStater: StepperState = {
  modal: false,
  currentStep: -1,
  stepContent: StepContent.StartTx,
  items: [],
  chainId: null,
};

export const stepperSlice = createSlice({
  name: 'stepper',
  initialState: initialStepperStater,
  reducers: {},
  extraReducers: builder => {
    builder
      .addCase(stepperStart.fulfilled, (sliceState, action) => {
        const { chainId, stepIndex, modal } = action.payload;
        sliceState.chainId = chainId;
        sliceState.currentStep = stepIndex;
        sliceState.modal = modal;
      })
      .addCase(stepperReset, () => {
        return initialStepperStater;
      })
      .addCase(stepperAddStep, (sliceState, action) => {
        sliceState.items.push(action.payload.step);
      })
      .addCase(stepperUpdateCurrentStep, (sliceState, action) => {
        sliceState.items[sliceState.currentStep].pending = action.payload.pending;
      })
      .addCase(stepperSetCurrentStepZapDetails, (sliceState, action) => {
        const item = sliceState.items[sliceState.currentStep];
        if (item) {
          item.extraInfo = { ...item.extraInfo, zapDetails: action.payload.zapDetails };
        }
      })
      .addCase(stepperUpdateCurrentStepIndex, (sliceState, action) => {
        sliceState.currentStep = action.payload.stepIndex;
      })
      .addCase(stepperSetModel, (sliceState, action) => {
        sliceState.modal = action.payload.modal;
      })
      .addCase(stepperSetChainId, (sliceState, action) => {
        sliceState.chainId = action.payload.chainId;
      })
      .addCase(stepperSetStepContent, (sliceState, action) => {
        sliceState.stepContent = action.payload.stepContent;
      })
      .addCase(stepperSetBridgeStatus, (sliceState, action) => {
        sliceState.bridgeStatus = {
          ...sliceState.bridgeStatus,
          ...action.payload,
        } as StepperState['bridgeStatus'];
      })
      .addCase(stepperSetRecoveryExecution, (sliceState, action) => {
        sliceState.isRecoveryExecution = action.payload;
      })
      .addCase(fetchCCTPDstTokensReturned.fulfilled, (sliceState, action) => {
        if (sliceState.bridgeStatus?.srcTxHash === action.meta.arg.srcTxHash) {
          sliceState.bridgeStatus.dstTokensReturned = action.payload;
        }
      })
      .addCase(fetchCrossChainSrcTokensReturned.fulfilled, (sliceState, action) => {
        if (sliceState.bridgeStatus?.srcTxHash === action.meta.arg.srcTxHash) {
          sliceState.bridgeStatus.srcTokensReturned = action.payload;
        }
      });
  },
});
