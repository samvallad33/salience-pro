import {browserReads} from './browser';
import {desktopReads} from './desktop/runtime';
export const reads = __DESKTOP__ ? desktopReads : browserReads;
